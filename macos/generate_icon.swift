import Foundation
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers

let args = CommandLine.arguments
let srcPath = args.count > 1 ? args[1] : "icon_source.jpg"
let outPath = args.count > 2 ? args[2] : "AppIcon.icns"

guard let srcProvider = CGDataProvider(url: URL(fileURLWithPath: srcPath) as CFURL),
      let srcImgSource = CGImageSourceCreateWithDataProvider(srcProvider, nil),
      let srcImage = CGImageSourceCreateImageAtIndex(srcImgSource, 0, nil) else {
    fatalError("Failed to load source icon image at \(srcPath)")
}

func renderMacIconPng(size: Int) -> Data {
    let colorSpace = CGColorSpaceCreateDeviceRGB()
    guard let ctx = CGContext(
        data: nil,
        width: size,
        height: size,
        bitsPerComponent: 8,
        bytesPerRow: size * 4,
        space: colorSpace,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    ) else {
        fatalError("Failed to create CGContext")
    }

    ctx.interpolationQuality = .high
    let fSize = CGFloat(size)
    ctx.clear(CGRect(x: 0, y: 0, width: fSize, height: fSize))

    // 标准 macOS Big Sur+ 应用图标安全留边 (~8.2%) 与圆角
    let inset = fSize * 0.082
    let cardRect = CGRect(x: inset, y: inset, width: fSize - inset * 2, height: fSize - inset * 2)
    let corner = cardRect.width * 0.225
    let clipPath = CGPath(roundedRect: cardRect, cornerWidth: corner, cornerHeight: corner, transform: nil)

    // 极轻柔和阴影（让浅色水彩图标在浅色 Dock 上也有立体边界）
    ctx.saveGState()
    ctx.setShadow(offset: CGSize(width: 0, height: -fSize * 0.012), blur: fSize * 0.028, color: CGColor(red: 0.12, green: 0.14, blue: 0.16, alpha: 0.22))
    ctx.setFillColor(red: 0.98, green: 0.98, blue: 0.96, alpha: 1.0)
    ctx.addPath(clipPath)
    ctx.fillPath()
    ctx.restoreGState()

    // 裁切并绘制高清百合水彩图
    ctx.saveGState()
    ctx.addPath(clipPath)
    ctx.clip()
    ctx.draw(srcImage, in: cardRect)
    ctx.restoreGState()

    // 极细微边线增强清晰度
    ctx.setStrokeColor(red: 0.12, green: 0.14, blue: 0.16, alpha: 0.09)
    ctx.setLineWidth(max(1.0, fSize * 0.004))
    ctx.addPath(clipPath)
    ctx.strokePath()

    guard let cgImage = ctx.makeImage() else { fatalError("Failed to make CGImage") }
    let data = NSMutableData()
    guard let dest = CGImageDestinationCreateWithData(data, UTType.png.identifier as CFString, 1, nil) else {
        fatalError("Failed to create PNG destination")
    }
    CGImageDestinationAddImage(dest, cgImage, nil)
    guard CGImageDestinationFinalize(dest) else { fatalError("Failed to finalize PNG") }
    return data as Data
}

func appendUInt32BE(_ data: inout Data, _ val: UInt32) {
    var be = val.bigEndian
    withUnsafeBytes(of: &be) { data.append(contentsOf: $0) }
}

let entries: [(String, Int)] = [
    ("icp4", 16),
    ("icp5", 32),
    ("icp6", 64),
    ("ic07", 128),
    ("ic08", 256),
    ("ic09", 512),
    ("ic10", 1024),
    ("ic11", 32),
    ("ic12", 64),
    ("ic13", 256),
    ("ic14", 512)
]

var body = Data()
for (fourCC, sz) in entries {
    let png = renderMacIconPng(size: sz)
    body.append(contentsOf: fourCC.utf8)
    appendUInt32BE(&body, UInt32(8 + png.count))
    body.append(png)
}

var icns = Data()
icns.append(contentsOf: "icns".utf8)
appendUInt32BE(&icns, UInt32(8 + body.count))
icns.append(body)

try icns.write(to: URL(fileURLWithPath: outPath))
