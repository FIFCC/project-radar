import Foundation
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers

func renderPng(size: Int) -> Data {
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

    let s = CGFloat(size) / 1024.0
    ctx.scaleBy(x: s, y: s)

    func fillRoundedRect(_ rect: CGRect, radius: CGFloat, r: CGFloat, g: CGFloat, b: CGFloat, a: CGFloat) {
        let path = CGPath(roundedRect: rect, cornerWidth: radius, cornerHeight: radius, transform: nil)
        ctx.setFillColor(red: r, green: g, blue: b, alpha: a)
        ctx.addPath(path)
        ctx.fillPath()
    }

    ctx.clear(CGRect(x: 0, y: 0, width: 1024, height: 1024))
    fillRoundedRect(CGRect(x: 84, y: 84, width: 856, height: 856), radius: 196, r: 0.122, g: 0.137, b: 0.157, a: 1.0)
    fillRoundedRect(CGRect(x: 240, y: 240, width: 152, height: 500), radius: 36, r: 1, g: 1, b: 1, a: 0.95)
    fillRoundedRect(CGRect(x: 436, y: 380, width: 152, height: 360), radius: 36, r: 1, g: 1, b: 1, a: 0.72)
    fillRoundedRect(CGRect(x: 632, y: 492, width: 152, height: 248), radius: 36, r: 1, g: 1, b: 1, a: 0.46)

    ctx.setFillColor(red: 0.357, green: 0.604, blue: 0.471, alpha: 1.0)
    ctx.fillEllipse(in: CGRect(x: 642, y: 256, width: 132, height: 132))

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

// 标准 macOS .icns 现代 PNG chunk 封装（icp4/icp5/ic07/ic08/ic09/ic10/ic11/ic12/ic13/ic14）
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
    let png = renderPng(size: sz)
    body.append(contentsOf: fourCC.utf8)
    appendUInt32BE(&body, UInt32(8 + png.count))
    body.append(png)
}

var icns = Data()
icns.append(contentsOf: "icns".utf8)
appendUInt32BE(&icns, UInt32(8 + body.count))
icns.append(body)

let outPath = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "AppIcon.icns"
try icns.write(to: URL(fileURLWithPath: outPath))
