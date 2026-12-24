import SwiftUI
#if canImport(UIKit)
import UIKit
#else
import AppKit
#endif

#if os(iOS)
/// 输入框里的文本框。SwiftUI 的 TextField 在中文输入法拼字（marked text）的时候不认程序改的值：
/// 拼音还没上屏就点发送，发出去之后框里留着半截字，绑定的内容却已经清空，按钮变回语音，再点就进了语音对话。
/// 这里直接用 UITextView：清空时先把拼字结束掉再清，框里显示的永远和绑定的一致。
/// 回车键是发送；最多长到 10 行（小屏幕少几行），再多在框里滚动。
struct ComposerTextView: UIViewRepresentable {
    @Binding var text: String
    @Binding var focused: Bool
    let placeholder: String
    let onSubmit: () -> Void

    /// 6 行太少，照 Claude 给到 10 行，写长段也不用另做展开。
    private static let maxLines = 10
    /// 输入框最多占屏幕高度的这么多：小屏幕上键盘一弹，10 行就把对话挤没了，少几行给对话留地方。
    private static let maxScreenShare: CGFloat = 0.3

    func makeUIView(context: Context) -> UITextView {
        let view = UITextView()
        view.delegate = context.coordinator
        view.font = .preferredFont(forTextStyle: .body)
        view.adjustsFontForContentSizeCategory = true
        view.textColor = UIColor(Color.ink)
        view.tintColor = UIColor(Color.ink)
        view.backgroundColor = .clear
        view.textContainerInset = .zero
        view.textContainer.lineFragmentPadding = 0
        view.isScrollEnabled = false
        view.returnKeyType = .send
        view.enablesReturnKeyAutomatically = true
        view.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        view.accessibilityLabel = placeholder
        context.coordinator.placeholder.text = placeholder
        context.coordinator.placeholder.font = view.font
        context.coordinator.placeholder.textColor = UIColor(Color.mute)
        context.coordinator.placeholder.adjustsFontForContentSizeCategory = true
        context.coordinator.placeholder.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(context.coordinator.placeholder)
        NSLayoutConstraint.activate([
            context.coordinator.placeholder.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            context.coordinator.placeholder.topAnchor.constraint(equalTo: view.topAnchor),
        ])
        return view
    }

    func updateUIView(_ view: UITextView, context: Context) {
        context.coordinator.parent = self
        if view.text != text {
            // 正在拼字时先结束拼字，不然输入法会把拼音再写回去。
            if view.markedTextRange != nil { view.unmarkText() }
            view.text = text
        }
        context.coordinator.placeholder.text = placeholder
        context.coordinator.refreshPlaceholder(view)
        // 只在外面真的改了焦点时才去切第一响应者。每次刷新都按绑定的值对一遍会和键盘自己的状态打架：
        // 点进输入框、发出一句的那一刻，绑定还是旧值，键盘就被收起又弹出来（用户说"一直弹弹弹"）。
        let coordinator = context.coordinator
        guard focused != coordinator.appliedFocus else { return }
        coordinator.appliedFocus = focused
        DispatchQueue.main.async {
            if focused, !view.isFirstResponder { view.becomeFirstResponder() }
            if !focused, view.isFirstResponder { view.resignFirstResponder() }
        }
    }

    func sizeThatFits(_ proposal: ProposedViewSize, uiView view: UITextView, context: Context) -> CGSize? {
        guard let width = proposal.width, width > 0 else { return nil }
        let lineHeight = view.font?.lineHeight ?? 22
        let fitting = view.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude)).height
        // 中文走的是苹方，一行比 font.lineHeight 高，按 lineHeight 乘行数会少半行，顶上那行被切一半。
        // 用真的中文行量出上限；小屏幕上超过屏幕的三成就少几行，始终是整行。
        let coordinator = context.coordinator
        let screenHeight = view.window?.bounds.height ?? 800
        var lines = Self.maxLines
        while lines > 4, coordinator.height(for: view, lines: lines) > screenHeight * Self.maxScreenShare { lines -= 1 }
        let maxHeight = coordinator.height(for: view, lines: lines)
        let scrolls = fitting > maxHeight
        // SwiftUI 量尺寸时会拿别的宽度来试（比如很宽的理想宽度，一行就排下了），只按框真实的宽度决定要不要在框里滚，
        // 不然滚动开了又关，光标跳。
        let realWidth = view.bounds.width == 0 || abs(width - view.bounds.width) < 1
        if realWidth, view.isScrollEnabled != scrolls {
            DispatchQueue.main.async {
                view.isScrollEnabled = scrolls
                // 刚长满、开始在框里滚的那一下，光标所在的那行要露出来，不然打的字落在框外面看不见。
                if scrolls { view.scrollRangeToVisible(view.selectedRange) }
            }
        }
        return CGSize(width: width, height: max(lineHeight, min(fitting, maxHeight)))
    }

    func makeCoordinator() -> Coordinator { Coordinator(parent: self) }

    @MainActor
    final class Coordinator: NSObject, UITextViewDelegate {
        var parent: ComposerTextView
        let placeholder = UILabel()
        /// 最近一次已经落实到键盘上的焦点：键盘自己弹起、收起时也记在这里。
        var appliedFocus = false

        init(parent: ComposerTextView) {
            self.parent = parent
        }

        private var measuredFont: UIFont?
        private var measuredHeights: [Int: CGFloat] = [:]

        /// 几行中文实际排出来多高。字号跟着系统字体大小变，变了就重新量。
        func height(for view: UITextView, lines: Int) -> CGFloat {
            let font = view.font ?? .preferredFont(forTextStyle: .body)
            if measuredFont != font {
                measuredFont = font
                measuredHeights = [:]
            }
            if let height = measuredHeights[lines] { return height }
            let sample = Array(repeating: "中", count: lines).joined(separator: "\n")
            let height = ceil((sample as NSString).boundingRect(
                with: CGSize(width: CGFloat.greatestFiniteMagnitude, height: .greatestFiniteMagnitude),
                options: [.usesLineFragmentOrigin, .usesFontLeading],
                attributes: [.font: font],
                context: nil
            ).height)
            measuredHeights[lines] = height
            return height
        }

        func refreshPlaceholder(_ view: UITextView) {
            placeholder.isHidden = !view.text.isEmpty || view.markedTextRange != nil
        }

        func textViewDidChange(_ view: UITextView) {
            refreshPlaceholder(view)
            if parent.text != view.text { parent.text = view.text }
        }

        func textView(_ view: UITextView, shouldChangeTextIn range: NSRange, replacementText replacement: String) -> Bool {
            // 回车是发送；换行要在粘贴的内容里带进来。
            guard replacement == "\n" else { return true }
            if view.markedTextRange != nil { view.unmarkText() }
            parent.text = view.text
            parent.onSubmit()
            return false
        }

        func textViewDidBeginEditing(_ view: UITextView) {
            appliedFocus = true
            if !parent.focused { parent.focused = true }
        }

        func textViewDidEndEditing(_ view: UITextView) {
            appliedFocus = false
            if parent.focused { parent.focused = false }
        }
    }
}
#endif
