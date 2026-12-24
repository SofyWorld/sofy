import SwiftUI
import CoreImage.CIFilterBuiltins
import SofyCore

/// Mac 登录页上「用手机登录」：出码和二维码，他在手机 Sofy 的设置 →「登录电脑」里扫或输码，
/// 这边每两秒问一次后端，认领了就登进同一个号。码 10 分钟过期，过期了自动换一个新的。
struct MacPairSignIn: View {
    let baseURL: URL
    let onSignedIn: (AccountSignIn.Issued) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var ticket: AccountSignIn.PairTicket?
    @State private var failure: String?

    var body: some View {
        VStack(spacing: Space.group) {
            VStack(spacing: Space.pair) {
                Text(String(localized: "用手机登录", comment: "Mac 登录页：用已经登录的手机扫码登录这台电脑，弹窗标题"))
                    .sofyText(.pageTitle)
                Text(String(localized: "在手机上打开 Sofy，进设置里的「登录电脑」，扫这个码或者输入下面几位。", comment: "Mac 用手机登录弹窗的说明"))
                    .sofyText(.caption)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
            }
            ZStack {
                RoundedRectangle(cornerRadius: Radius.slip, style: .continuous)
                    .fill(Color.white)
                if let image = ticket.flatMap(\.link).flatMap(Self.qrImage) {
                    Image(decorative: image, scale: 1)
                        .interpolation(.none)
                        .resizable()
                        .padding(Space.row)
                } else {
                    ProgressView()
                }
            }
            .frame(width: 200, height: 200)
            Text(ticket?.code ?? " ")
                .font(.codeInput)
                .tracking(6)
                .foregroundStyle(Color.ink)
                .textSelection(.enabled)
            if let failure {
                Text(failure)
                    .sofyText(.caption)
                    .foregroundStyle(Color.stickerRed)
                    .multilineTextAlignment(.center)
            }
            Button(String(localized: "取消")) { dismiss() }
                .foregroundStyle(Color.mute)
        }
        .padding(Space.card)
        .frame(width: 380)
        .background(Color.canvas)
        .task { await run() }
    }

    /// 开一个码、一直问到登进来或者这个弹窗关掉；过期了换新码。
    private func run() async {
        while !Task.isCancelled {
            do throws(AccountSignIn.Failure) {
                let current = try await AccountSignIn.startPair(device: Host.current().localizedName ?? "Mac", baseURL: baseURL)
                ticket = current
                failure = nil
                let interval = Duration.seconds(current.pollIntervalSeconds ?? 2)
                polling: while !Task.isCancelled {
                    try? await Task.sleep(for: interval)
                    switch try await AccountSignIn.pollPair(current, baseURL: baseURL) {
                    case .pending: continue
                    case .expired: break polling
                    case .signedIn(let issued):
                        onSignedIn(issued)
                        dismiss()
                        return
                    }
                }
            } catch {
                failure = error.message
                try? await Task.sleep(for: .seconds(5))
            }
        }
    }

    private static func qrImage(for link: URL) -> CGImage? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(link.absoluteString.utf8)
        filter.correctionLevel = "M"
        guard let output = filter.outputImage else { return nil }
        return CIContext().createCGImage(output, from: output.extent)
    }
}
