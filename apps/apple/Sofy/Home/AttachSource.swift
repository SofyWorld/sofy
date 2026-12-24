import SwiftUI

/// 加号托盘里的几件。「打电话」是和 Sofy 连续语音对话，和微信加号里的语音通话一个位置。
enum AttachSource: CaseIterable {
    case photos, camera, files, call

    var title: String {
        switch self {
        case .photos: String(localized: "照片", comment: "加号托盘：从相册选照片")
        case .camera: String(localized: "拍一张", comment: "加号托盘：开相机拍照")
        case .files: String(localized: "文件", comment: "加号托盘：从“文件”选文件")
        case .call: String(localized: "打电话", comment: "加号托盘：和 Sofy 连续语音对话")
        }
    }

    var object: ClayObject {
        switch self {
        case .photos: .photos
        case .camera: .camera
        case .files: .folder
        case .call: .phone
        }
    }
}
