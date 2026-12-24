import StoreKit
import SwiftUI
import os
import SofyCore
import SofyLog

/// Sofy Plus 这一页。
/// 没订阅时是付费墙：一只 Sofy、一句标题、一句他眼下的处境，中间一张卡说清订阅含什么；两档、买的按钮、扣款说明和条款钉在底下，
/// 和苹果自己的订阅页一个结构，不用往下翻就能买。订阅用户这个月的用完了，整页弹出的是同一个骨架，挑的是加量包。
/// 订阅了、从设置点进来，是会员卡（这个月还剩多少）、加量包、管理订阅。
/// 从设置推进来（同一个抽屉里推进，不叠一层）；试用用完、这个月的用量用完时首页整页弹出；
/// 试用里 Sofy 第一次主动找过他、他回完话时也整页弹一次（PaywallReason.offer）。
/// 价格一律从 StoreKit 读，不写死；扣款的金额是价格里最醒目的（App Store 3.1.2），恢复购买、条款、隐私一直在底下。
struct PlusPage: View {
    var reason: PaywallReason = .browse
    /// 整页弹出时由外面给关闭；推进来的不给，用系统的返回。
    var onClose: (() -> Void)?

    @State private var billing = Billing.shared
    @State private var plan = Billing.yearly
    @State private var pack = Billing.smallPack
    @State private var message: String?
    @State private var managing = false
    @State private var mood: SofyMood = .idle
    /// 买成一次加一：成功的震动跟着它。
    @State private var bought = 0
    @Environment(\.openURL) private var openURL
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        Group {
            if reason == .quotaOut {
                packOffer
            } else if billing.wallet?.isSubscribed == true {
                membership
            } else {
                paywall
            }
        }
        // 和设置页一样透出抽屉的磨砂：原来这一页是实底，从设置推进来时底色一下子变了（深色下尤其明显）。
        .glassPage()
        // 不写导航栏标题：页面自己的大字（付费墙的 Sofy Plus、会员卡上的 Sofy Plus）就是标题，栏里再写一遍是重复。
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if let onClose {
                ToolbarItem(placement: .topBarTrailing) {
                    Button(action: onClose) { GlyphLabel(title: String(localized: "关闭"), glyph: .close) }
                }
            }
        }
        .manageSubscriptionsSheet(isPresented: $managing)
        .haptic(.success, trigger: bought)
        .task {
            LoadTrace.open("plus")
            await billing.refreshForPage()
        }
        .alert(Text(verbatim: "Sofy Plus"), isPresented: Binding(get: { message != nil }, set: { if !$0 { message = nil } })) {
            Button(String(localized: "好", comment: "提示框的确认按钮"), role: .cancel) {}
        } message: {
            Text(message ?? "")
        }
    }

    // MARK: 没订阅：付费墙

    /// 一天里改了好几版都不行，最后定的方向是用画面讲：
    /// 顶上一段短片（SofyFilm）：他说想学摄影，Sofy 替他找齐资料、陪他练出一张好照片；下面只有 Sofy Plus、一句他的数，和底下的开关、价格、按钮。
    private var paywall: some View {
        ScrollView {
            VStack(spacing: 0) {
                SofyFilm(ground: Color.canvas)
                    .frame(height: 430)
                VStack(spacing: Space.inline) {
                    Text(verbatim: "Sofy Plus")
                        .sofyText(.pageTitle)
                    if let line = reelCaption {
                        Text(line)
                            .font(.callout)
                            .foregroundStyle(Color.mute)
                            .multilineTextAlignment(.center)
                    }
                }
                .padding(.horizontal, PageLayout.margin)
                .padding(.bottom, Space.card)
            }
            .frame(maxWidth: .infinity)
        }
        // 动画从抽屉最顶上铺下来，关闭按钮浮在天上。
        .ignoresSafeArea(.container, edges: .top)
        // 实的页面底色：动画最下面那道地面就是这个颜色，Sofy 站在页面上，没有接缝（磨砂的底色对不上）。
        .background(Color.canvas.ignoresSafeArea())
        .scrollIndicators(.hidden)
        .scrollBounceBehavior(.basedOnSize)
        .pinnedToBottom {
            VStack(spacing: Space.row) { planBar }
                .padding(.horizontal, PageLayout.margin)
                .padding(.top, Space.row)
                .frame(maxWidth: 520)
                .frame(maxWidth: .infinity)
        }
    }

    /// Sofy Plus 下面那一句：试用用完了、到期了先说处境；不然说这些天它记住了他多少事；新号什么都没有就不写。
    private var reelCaption: String? {
        if reason == .trialOver || reason == .offer || billing.wallet?.tier == "empty" { return paywallSubtitle }
        // 头一两天的新号不说：「这 0 天，它记住了你 1 件事」读着像出错了（模拟器上的新号）。
        guard let recap, recap.remembered > 0, recap.days >= 2 else { return paywallSubtitle }
        return String(localized: "这 \(recap.days) 天，它记住了你 \(recap.remembered) 件事", comment: "付费墙动画下面的一句：用 Sofy 的天数和 Sofy 记住的事的件数")
    }

    /// 底下钉着的一块：年付月付的开关、这一档的价格和折合每天多少、按钮、一行扣款说明、链接。
    /// 底下钉着的一块，只有三样：价格写在年付月付开关里，一个按钮，
    /// 一行 12 号灰字，恢复购买、条款、隐私都是这句话里的链接。
    @ViewBuilder private var planBar: some View {
        PlanSwitch(plan: $plan, options: [
            .init(id: Billing.yearly, title: Self.yearlyTitle, price: priceLabel(Billing.yearly, unit: String(localized: "plus.unit.perYear", defaultValue: "/年", comment: "价格后面的单位：每年")), badge: savingBadge),
            .init(id: Billing.monthly, title: Self.monthlyTitle, price: priceLabel(Billing.monthly, unit: String(localized: "plus.unit.perMonth", defaultValue: "/月", comment: "价格后面的单位：每月")), badge: nil),
        ])
        PrimaryCapsule(title: billing.isAvailable(plan) ? buyTitle : unavailable,
                       busy: billing.buying == plan, enabled: billing.isAvailable(plan)) {
            Task { await buy(plan) }
        }
        legalLine
    }

    /// 买的按钮：年付挂着免费试用写「免费试用 7 天」，不然「订阅 Sofy Plus」。
    private var buyTitle: String {
        if plan == Billing.yearly, let days = billing.yearlyTrialDays {
            return String(localized: "免费试用 \(days) 天", comment: "付费墙的按钮：年付带苹果的免费试用，中间是天数")
        }
        return String(localized: "订阅 Sofy Plus")
    }

    /// 开关里那一档的价格：「$79.99/年」。还在等 App Store、本机也没存过就是 nil（摆骨架）；取不到写「—」。
    private func priceLabel(_ id: String, unit: String) -> String? {
        guard let price = billing.price(id) else { return billing.priceLoading(id) ? nil : "—" }
        return price + unit
    }

    /// 年付带免费试用时的扣款说明：试用几天、之后每年扣多少、试用结束前一天可取消（App Store 3.1.2）。没有试用是 nil。
    private var trialLine: AttributedString? {
        guard plan == Billing.yearly, let days = billing.yearlyTrialDays, let price = billing.price(Billing.yearly) else { return nil }
        return AttributedString(localized: "前 \(days) 天免费，之后每年 \(price) 自动续费，试用结束前一天可取消。[恢复购买](sofy-legal://restore)、[条款](sofy-legal://terms)、[隐私](sofy-legal://privacy)",
                                comment: "付费墙按钮下面的小字（年付带苹果的免费试用）：前面是试用天数，后面是每年的价格。方括号里的是链接，保留方括号和后面括号里的地址，只翻方括号里的字")
    }

    /// 扣款说明一句话，恢复购买、条款、隐私是句子里的链接（和欢迎页登录按钮下面那行同一个做法）。整句一个译文，各语言自己排语序。
    private var legalLine: some View {
        Text(trialLine ?? (plan == Billing.yearly
             ? AttributedString(localized: "年付自动续费，到期前一天可取消。[恢复购买](sofy-legal://restore)、[条款](sofy-legal://terms)、[隐私](sofy-legal://privacy)",
                                comment: "付费墙按钮下面的小字（年付）。方括号里的是链接，保留方括号和后面括号里的地址，只翻方括号里的字")
             : AttributedString(localized: "月付自动续费，到期前一天可取消。[恢复购买](sofy-legal://restore)、[条款](sofy-legal://terms)、[隐私](sofy-legal://privacy)",
                                comment: "付费墙按钮下面的小字（月付）。方括号里的是链接，保留方括号和后面括号里的地址，只翻方括号里的字")))
            .font(.legal)
            .foregroundStyle(Color.mute)
            .tint(Color.ink)
            .multilineTextAlignment(.center)
            .fixedSize(horizontal: false, vertical: true)
            .environment(\.openURL, OpenURLAction { url in
                switch url.host() {
                case "restore": Task { await restore() }
                case "terms": openURL.inApp(LegalLinks.terms)
                case "privacy": openURL.inApp(LegalLinks.privacy)
                default: return .discarded
                }
                return .handled
            })
    }

    private var recap: Billing.Recap? {
        guard let recap = billing.recap, !recap.isEmpty else { return nil }
        return recap
    }

    /// 标题下那一句说他眼下的处境：试用还剩多少、哪样用完了。说不出来就不写，不放口号。
    private var paywallSubtitle: String? {
        let lapsed = billing.wallet?.lapsed == true
        if reason == .trialOver {
            if lapsed { return String(localized: "Sofy Plus 到期了") }
            // 送的额度用完了、年付还能先免费试几天：两件事说在一句里，不然标题说「用完了」、按钮又写「免费试用」，读着矛盾。
            if let days = billing.yearlyTrialDays {
                return String(localized: "送的额度用完了，年付可以先免费用 \(days) 天", comment: "付费墙标题下一句：Sofy 送的试用额度用完了，年付还带苹果的免费试用，后面是天数")
            }
            return String(localized: "试用额度用完了")
        }
        if reason == .offer {
            return String(localized: "它已经开始主动来找你了，订阅以后会一直这样", comment: "付费墙标题下一句：Sofy 第一次主动找过他以后弹出的 Sofy Plus 介绍，「它」是 Sofy")
        }
        guard let wallet = billing.wallet else { return nil }
        switch wallet.tier {
        case "trial": return wallet.trialLeft.map { String(localized: "试用额度还剩 \(PlusFace.percent($0))") }
        case "pack": return String(localized: "加量包还够用大约 \(PackSpan(months: wallet.packMonths).length)", comment: "后面是几周或几个月")
        case "empty":
            if !lapsed, let days = billing.yearlyTrialDays {
                return String(localized: "送的额度用完了，年付可以先免费用 \(days) 天", comment: "付费墙标题下一句：Sofy 送的试用额度用完了，年付还带苹果的免费试用，后面是天数")
            }
            return lapsed ? String(localized: "Sofy Plus 到期了，续订以后接着用") : String(localized: "试用额度用完了，订阅以后接着用")
        default: return nil
        }
    }

    /// 年付名字旁边的铬黄小胶囊：比按月付一年省几成。算不出来就不贴。
    private var savingBadge: String? {
        guard let saving = billing.yearlySaving else { return nil }
        let percent = (Double(saving) / 100).formatted(.percent.precision(.fractionLength(0)))
        return String(localized: "省 \(percent)", comment: "年付旁边的小标：比月付省的百分比")
    }

    private var unavailable: String {
        billing.productsFailed ? String(localized: "现在连不上 App Store") : String(localized: "价格加载中")
    }

    // MARK: 订阅用户这个月的用完了：加量包

    /// 和付费墙同一个骨架：标题说用完了、哪天补满，三行字说不买会怎样、买了怎么用，底下挑大包小包。
    private var packOffer: some View {
        offer(title: String(localized: "这个月的用完了"), subtitle: packSubtitle) {
            includes([String(localized: "Sofy 每天照常替你理好今天的事"),
                      String(localized: "到点提醒也照常"),
                      String(localized: "加量包用不完留到下个月")])
        } bar: {
            choices {
                optionRow(Billing.smallPack, title: Self.smallPackTitle, unit: nil, note: Self.smallPackNote, selection: $pack)
                optionRow(Billing.largePack, title: Self.largePackTitle, unit: nil, note: Self.largePackNote, selection: $pack)
            }
            PrimaryCapsule(title: billing.isAvailable(pack) ? (pack == Billing.smallPack ? String(localized: "买小加量包") : String(localized: "买大加量包")) : unavailable,
                           busy: billing.buying == pack, enabled: billing.isAvailable(pack)) {
                Task { await buy(pack) }
            }
            fineprint(String(localized: "一次买断，不会自动续费。"))
            links(restore: false)
        }
    }

    private var packSubtitle: String {
        guard let day = PlusFace.refillDay(billing.wallet) else { return String(localized: "等不及的话，买一份加量包接着聊") }
        return String(localized: "\(day)补满，等不及的话买一份加量包接着聊", comment: "前面是几月几日")
    }

    // MARK: 两页共用的骨架

    /// 上面和欢迎页一样：一只大 Sofy、一句宋体大标题、一行灰字，再三行字说含什么；挑哪一档和买的按钮钉在底下。
    private func offer<Content: View, Bar: View>(title: String, subtitle: String?,
                                                @ViewBuilder content: () -> Content,
                                                @ViewBuilder bar: () -> Bar) -> some View {
        ScrollView {
            VStack(spacing: Space.group) {
                hero(title: title, subtitle: subtitle)
                content()
            }
            .padding(.horizontal, PageLayout.margin)
            .padding(.vertical, Space.card)
            .frame(maxWidth: 520)
            .frame(maxWidth: .infinity)
        }
        .scrollIndicators(.hidden)
        .scrollBounceBehavior(.basedOnSize)
        .pinnedToBottom {
            VStack(spacing: Space.row) { bar() }
                .padding(.horizontal, PageLayout.margin)
                .padding(.top, Space.row)
                .frame(maxWidth: 520)
                .frame(maxWidth: .infinity)
        }
    }

    /// 一只大 Sofy 和一句话，和欢迎页同一个尺寸、同一个宋体。进来时蹦一下，点它也蹦。
    private func hero(title: String, subtitle: String?) -> some View {
        VStack(spacing: Space.card + 4) {
            SofyView(mood: mood)
                .frame(width: 120)
                .contentShape(.rect)
                .onTapGesture { Task { await hop() } }
                .accessibilityHidden(true)
            VStack(spacing: Space.row) {
                Text(title)
                    .sofyText(.pageTitle)
                if let subtitle {
                    Text(subtitle)
                        .font(.callout)
                        .foregroundStyle(Color.mute)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
        .task {
            try? await Task.sleep(for: .milliseconds(350))
            await hop()
        }
    }

    /// 含什么：三行字，前面一个小勾，整块居中、字左对齐。不配黏土物件，不垫卡（物件放在卖东西的页面上像玩具）。
    private func includes(_ lines: [String]) -> some View {
        VStack(alignment: .leading, spacing: Space.row) {
            ForEach(lines, id: \.self) { line in
                HStack(alignment: .firstTextBaseline, spacing: Space.inline + 2) {
                    Image(systemName: "checkmark")
                        .font(.glyph(.small))
                        .foregroundStyle(Color.ink)
                    Text(line)
                        .font(.callout)
                        .foregroundStyle(Color.ink)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
        .frame(maxWidth: .infinity)
    }

    /// 两档收在一张卡里，中间一道细线，和系统的订阅页一样；挑中的那行左边是墨色的勾，另一行是灰圈。
    private func choices<Rows: View>(@ViewBuilder _ rows: () -> Rows) -> some View {
        HubListCard(separatorInset: Space.card) { rows() }
    }

    /// 一档（订阅的年付月付、加量包的大小）：左边勾或圈，名字和灰字，右边是价格。
    /// 价格是这一行最醒目的字（App Store 3.1.2）：宋体的数，单位灰字跟在后面。
    private func optionRow(_ id: String, title: String, unit: String?, note: String?, selection: Binding<String>) -> some View {
        let chosen = selection.wrappedValue == id
        return Button {
            withAnimation(Motion.small) { selection.wrappedValue = id }
        } label: {
            HStack(spacing: Space.row) {
                OptionMark(chosen: chosen)
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).sofyText(.name)
                    if let note {
                        Text(note).sofyText(.caption).lineLimit(1).minimumScaleFactor(0.85)
                    }
                }
                Spacer(minLength: Space.inline)
                HStack(alignment: .firstTextBaseline, spacing: 2) {
                    PriceText(price: billing.price(id), loading: billing.priceLoading(id))
                        .font(.planRowPrice)
                        .monospacedDigit()
                        .foregroundStyle(Color.ink)
                    if let unit {
                        Text(verbatim: unit)
                            .font(.small14.weight(.medium))
                            .foregroundStyle(Color.mute)
                    }
                }
                .fixedSize()
            }
            .padding(.horizontal, Space.card)
            // 比管理用的 64 行矮一点：两档加按钮钉在底下，上面「这些天」那张卡要整张露出来。
            .frame(height: 58)
            .contentShape(.rect)
        }
        .buttonStyle(PressableStyle())
        .accessibilityAddTraits(chosen ? .isSelected : [])
    }

    /// 扣款说明一句一行，手动断开：居中排时系统会把一句话从中间劈开。
    private func fineprint(_ lines: String...) -> some View {
        VStack(spacing: 2) {
            ForEach(lines, id: \.self) { Text($0) }
        }
        .sofyText(.caption)
        .multilineTextAlignment(.center)
        .fixedSize(horizontal: false, vertical: true)
    }

    // MARK: 订阅了：会员卡、加量包、管理订阅

    private var membership: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Space.group) {
                VStack(alignment: .leading, spacing: Space.row) {
                    PlusCard(wallet: billing.wallet)
                    Text("Sofy 主动替你做的也算在里面，每天有上限，不会占掉你聊天的那份。")
                        .sofyText(.caption)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.horizontal, PageLayout.outsideInset)
                }
                packs
                // 管理订阅：档位和续费日写在灰字里，右边只有箭头（行的右边只放一样）。点了是苹果自己的订阅管理。
                HubListCard {
                    Button { managing = true } label: {
                        SofyRow(glyph: .object(.calendar), title: String(localized: "管理订阅"), detail: renewalLine)
                    }
                    .buttonStyle(PressableStyle())
                }
                links(restore: true)
            }
            .padding(.horizontal, PageLayout.margin)
            .padding(.top, Space.card)
            .padding(.bottom, Space.page)
            .frame(maxWidth: 640)
            .frame(maxWidth: .infinity)
        }
        .scrollIndicators(.hidden)
    }

    /// 续费那一行：哪一档、哪天续、续不续、扣款有没有出问题。读不到（在别的 Apple 账户买的）就只说点进去能做什么。
    private var renewalLine: String {
        guard let renewal = billing.renewal else { return String(localized: "换档位、关自动续费都在这里") }
        if renewal.inGrace { return String(localized: "扣款没成功，点这里更新付款方式") }
        guard let date = renewal.expiresAt else { return renewal.isYearly ? Self.yearlyTitle : Self.monthlyTitle }
        let day = date.formatted(.dateTime.year().month().day())
        // 档位和续不续拼成整句，每种一句，不把「年付」「月付」插进句子里。
        switch (renewal.isYearly, renewal.willRenew) {
        case (true, true): return String(localized: "年付，\(day)自动续费", comment: "管理订阅的灰字，中间是续费日期")
        case (false, true): return String(localized: "月付，\(day)自动续费", comment: "管理订阅的灰字，中间是续费日期")
        case (true, false): return String(localized: "年付，用到\(day)，不再续费", comment: "管理订阅的灰字，中间是到期日期")
        case (false, false): return String(localized: "月付，用到\(day)，不再续费", comment: "管理订阅的灰字，中间是到期日期")
        }
    }

    private var packs: some View {
        VStack(alignment: .leading, spacing: Space.row) {
            HubGroupLabel(text: String(localized: "加量包"))
            HubListCard {
                packRow(Billing.smallPack, title: Self.smallPackTitle, detail: Self.smallPackNote, object: .battery)
                packRow(Billing.largePack, title: Self.largePackTitle, detail: Self.largePackNote, object: .battery)
            }
            Text(packNote)
                .sofyText(.caption)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.horizontal, PageLayout.outsideInset)
        }
    }

    private var packNote: String {
        guard let left = billing.wallet?.packMonths, left > 0 else { return String(localized: "这个月的用完后自动接上，不会过期。") }
        return String(localized: "还剩约 \(PackSpan(months: left).usage)。这个月的用完后自动接上，不会过期。", comment: "加量包下面的灰字，前面是还够几周或几个月的用量")
    }

    private func packRow(_ id: String, title: String, detail: String, object: ClayObject) -> some View {
        SofyRow(glyph: .object(object), title: title, detail: detail) {
            Button { Task { await buy(id) } } label: {
                Group {
                    if billing.buying == id { ProgressView() } else { PriceText(price: billing.price(id), loading: billing.priceLoading(id)).font(.subheadline.weight(.semibold)).monospacedDigit() }
                }
                .foregroundStyle(Color.ink)
                .padding(.horizontal, Space.row)
                .frame(height: Control.chip)
                .background { CapsuleSurface(style: .soft) }
            }
            .buttonStyle(PressableStyle())
            .disabled(!billing.isAvailable(id) || billing.buying != nil)
        }
    }

    // MARK: 底下

    /// 恢复购买、条款、隐私：小字，但每个都有 44 高的地方能点。
    private func links(restore showsRestore: Bool) -> some View {
        HStack(spacing: Space.card) {
            if showsRestore {
                footLink(String(localized: "恢复购买")) { Task { await restore() } }
            }
            footLink(String(localized: "使用条款")) { openURL.inApp(LegalLinks.terms) }
            footLink(String(localized: "隐私政策")) { openURL.inApp(LegalLinks.privacy) }
        }
        .frame(maxWidth: .infinity)
    }

    private func footLink(_ title: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title)
                .sofyText(.caption)
                .padding(.horizontal, Space.pair)
                .frame(minHeight: Control.button)
                .contentShape(.rect)
        }
        .buttonStyle(.plain)
    }

    private func hop() async {
        guard !reduceMotion, mood == .idle else { return }
        mood = .happy
        try? await Task.sleep(for: .milliseconds(700))
        if mood == .happy { mood = .idle }
    }

    private static let yearlyTitle = String(localized: "年付", comment: "订阅档位：按年付")
    private static let monthlyTitle = String(localized: "月付", comment: "订阅档位：按月付")
    private static let smallPackTitle = String(localized: "小加量包")
    private static let largePackTitle = String(localized: "大加量包")
    private static let smallPackNote = String(localized: "多一个月的用量")
    private static let largePackNote = String(localized: "多三个月的用量")

    /// 买成了不弹框：震一下，页面自己换成买到以后的样子（订阅了是会员卡，加量包是余量那一句）；整页弹出的直接收起。
    private func buy(_ id: String) async {
        switch await billing.buy(id) {
        case .done:
            bought += 1
            onClose?()
        case .pending:
            message = String(localized: "购买在等批准（比如家长同意），批下来会自动到账。")
        case .failed(let text):
            message = text
        case .cancelled:
            break
        }
    }

    private func restore() async {
        switch await billing.restore() {
        case .done: message = String(localized: "已恢复。")
        case .failed(let text): message = text
        default: break
        }
    }
}

private extension View {
    /// 钉在底下的一块：iOS 26 用系统的 safeAreaBar，滚到它下面的内容由系统柔化；更早的系统退回 safeAreaInset 加一层磨砂。
    @ViewBuilder
    func pinnedToBottom<Bar: View>(@ViewBuilder _ bar: () -> Bar) -> some View {
        if #available(iOS 26.0, macOS 26.0, *) {
            #if os(macOS)
            // Mac 的弹窗底下没有 Home 条让出来的安全区，扣款说明那行会贴着窗底被裁掉。
            safeAreaBar(edge: .bottom, spacing: 0) { bar().padding(.bottom, Space.card) }
            #else
            safeAreaBar(edge: .bottom, spacing: 0, content: bar)
            #endif
        } else {
            safeAreaInset(edge: .bottom, spacing: 0) { bar().background(.thickMaterial) }
        }
    }
}
