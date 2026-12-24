import QuickLookUI
import SwiftUI

/// Word、Excel、PPT 这些在 Mac 上也交给快速查看（iPhone 那份是 QLPreviewController）。
struct QuickLookReader: NSViewRepresentable {
    let url: URL

    func makeNSView(context: Context) -> QLPreviewView {
        let view = QLPreviewView(frame: .zero, style: .normal) ?? QLPreviewView()
        view.autostarts = true
        return view
    }

    func updateNSView(_ view: QLPreviewView, context: Context) {
        if (view.previewItem as? NSURL) as URL? != url { view.previewItem = url as NSURL }
    }
}
