// Generates the synthetic receipts, PDF and photos used by the on-device integration suite.
//
//   swift scripts/integration/generate-fixtures.swift example/src/integration/fixtures
//
// Output is committed, so this only needs re-running when the fixtures change.
// Every value asserted in example/src/integration/tests.ts comes from the text drawn here.

import AppKit
import CoreImage
import Foundation
import ImageIO
import UniformTypeIdentifiers

let outDir = URL(fileURLWithPath: CommandLine.arguments.count > 1
    ? CommandLine.arguments[1]
    : "example/src/integration/fixtures")
try FileManager.default.createDirectory(at: outDir, withIntermediateDirectories: true)

// MARK: - Drawing helpers

/// A receipt line: left text, optional right-aligned text, style.
struct Line {
    var left: String
    var right: String = ""
    var size: CGFloat = 34
    var bold = false
    var center = false
    var gap: CGFloat = 0  // extra space before the line
}

func font(_ size: CGFloat, bold: Bool) -> NSFont {
    NSFont(name: bold ? "Menlo-Bold" : "Menlo-Regular", size: size)
        ?? NSFont.monospacedSystemFont(ofSize: size, weight: bold ? .bold : .regular)
}

/// Draws receipt lines top-down into a CGContext whose origin is bottom-left.
func drawLines(_ lines: [Line], in ctx: CGContext, width: CGFloat, height: CGFloat, margin: CGFloat, top: CGFloat) {
    let gc = NSGraphicsContext(cgContext: ctx, flipped: false)
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = gc
    var y = height - top
    for line in lines {
        y -= line.gap
        let attrs: [NSAttributedString.Key: Any] = [.font: font(line.size, bold: line.bold), .foregroundColor: NSColor.black]
        let left = NSAttributedString(string: line.left, attributes: attrs)
        y -= line.size * 1.45
        if line.center {
            left.draw(at: CGPoint(x: (width - left.size().width) / 2, y: y))
        } else {
            left.draw(at: CGPoint(x: margin, y: y))
        }
        if !line.right.isEmpty {
            let right = NSAttributedString(string: line.right, attributes: attrs)
            right.draw(at: CGPoint(x: width - margin - right.size().width, y: y))
        }
    }
    NSGraphicsContext.restoreGraphicsState()
}

func bitmapContext(width: Int, height: Int) -> CGContext {
    let ctx = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
                        space: CGColorSpace(name: CGColorSpace.sRGB)!,
                        bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
    ctx.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
    ctx.fill(CGRect(x: 0, y: 0, width: width, height: height))
    return ctx
}

/// Width of every receipt image, in pixels. Tests assert it (tests.ts → RECEIPT_WIDTH).
let receiptWidth = 1000

func receiptImage(_ lines: [Line], width: Int = receiptWidth, height: Int = 1500, extra: ((CGContext) -> Void)? = nil) -> CGImage {
    let ctx = bitmapContext(width: width, height: height)
    drawLines(lines, in: ctx, width: CGFloat(width), height: CGFloat(height), margin: 60, top: 50)
    extra?(ctx)
    return ctx.makeImage()!
}

func write(_ image: CGImage, _ name: String, type: UTType, orientation: Int? = nil, quality: Double = 0.92) {
    let url = outDir.appendingPathComponent(name)
    let dest = CGImageDestinationCreateWithURL(url as CFURL, type.identifier as CFString, 1, nil)!
    var props: [CFString: Any] = [kCGImageDestinationLossyCompressionQuality: quality]
    if let orientation = orientation {
        props[kCGImagePropertyOrientation] = orientation
        props[kCGImagePropertyTIFFDictionary] = [kCGImagePropertyTIFFOrientation: orientation]
    }
    CGImageDestinationAddImage(dest, image, props as CFDictionary)
    precondition(CGImageDestinationFinalize(dest), "failed to write \(name)")
    print("wrote \(name)")
}

/// Rotates pixels 90° counter-clockwise. Stored with EXIF orientation 6 ("rotate 90° CW to display"),
/// the photo displays upright — but a reader that ignores EXIF sees it sideways.
func rotatedCounterClockwise(_ image: CGImage) -> CGImage {
    let ctx = bitmapContext(width: image.height, height: image.width)
    // CoreGraphics is y-up, so a positive angle turns the content counter-clockwise on screen.
    ctx.translateBy(x: CGFloat(image.height), y: 0)
    ctx.rotate(by: .pi / 2)
    ctx.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
    return ctx.makeImage()!
}

// MARK: - Fixtures

// 1. US grocery receipt — $, MM/DD/YYYY, TOTAL vs SUBTOTAL / TAX / CASH / CHANGE.
let usLines: [Line] = [
    Line(left: "GREENLEAF MARKET", size: 52, bold: true, center: true),
    Line(left: "1200 Harbor Ave, Portland OR", size: 28, center: true),
    Line(left: "Tel 503-555-0148", size: 28, center: true),
    Line(left: "Date: 11/22/2026", right: "Time: 14:32", gap: 30),
    Line(left: "Organic Apples", right: "6.49", gap: 30),
    Line(left: "Whole Milk 1 gal", right: "4.29"),
    Line(left: "Sourdough Bread", right: "5.99"),
    Line(left: "Coffee Beans 12oz", right: "13.99"),
    Line(left: "Free Range Eggs", right: "7.49"),
    Line(left: "Cheddar Cheese", right: "4.53"),
    Line(left: "SUBTOTAL", right: "42.78", gap: 30),
    Line(left: "TAX 8%", right: "3.42"),
    Line(left: "TOTAL", right: "$46.20", size: 44, bold: true, gap: 10),
    Line(left: "CASH", right: "50.00", gap: 20),
    Line(left: "CHANGE", right: "3.80"),
    Line(left: "THANK YOU FOR SHOPPING", size: 28, center: true, gap: 40),
]
let usReceipt = receiptImage(usLines)
write(usReceipt, "receipt-en-us.jpg", type: .jpeg)

// 2. Same receipt, pixels rotated + EXIF orientation 6 — must OCR as if upright.
write(rotatedCounterClockwise(usReceipt), "receipt-en-us-exif-rotated.jpg", type: .jpeg, orientation: 6)

// 3. German bakery receipt — EUR, comma decimals with thousands, DD.MM.YYYY, SUMME vs MwSt / BAR / Rückgeld.
let deReceipt = receiptImage([
    Line(left: "BÄCKEREI SONNENSCHEIN", size: 48, bold: true, center: true),
    Line(left: "Hauptstraße 12, 10115 Berlin", size: 28, center: true),
    Line(left: "Datum: 22.11.2026", right: "08:15", gap: 30),
    Line(left: "Hochzeitstorte 3 Etagen", right: "1.149,00", gap: 30),
    Line(left: "Brötchen x 24", right: "14,40"),
    Line(left: "Kaffee to go x 12", right: "71,16"),
    Line(left: "SUMME EUR", right: "1.234,56", size: 42, bold: true, gap: 30),
    Line(left: "MwSt 7%", right: "80,77", gap: 10),
    Line(left: "BAR", right: "1.250,00", gap: 10),
    Line(left: "Rückgeld", right: "15,44"),
    Line(left: "Vielen Dank für Ihren Einkauf", size: 28, center: true, gap: 40),
], height: 1250)
write(deReceipt, "receipt-de.png", type: .png)

// 4. Receipt with a QR code — exercises iOS 26 barcode detection.
let qrPayload = "RCPT-2026-11-22-0042"
let qrReceipt = receiptImage([
    Line(left: "CORNER CAFE", size: 52, bold: true, center: true),
    Line(left: "Date: 2026-11-22", right: "Time: 09:05", gap: 30),
    Line(left: "Flat White", right: "4.20", gap: 30),
    Line(left: "Croissant", right: "3.10"),
    Line(left: "TOTAL", right: "£7.30", size: 44, bold: true, gap: 30),
], height: 1500) { ctx in
    let filter = CIFilter(name: "CIQRCodeGenerator")!
    filter.setValue(Data(qrPayload.utf8), forKey: "inputMessage")
    filter.setValue("M", forKey: "inputCorrectionLevel")
    let qr = filter.outputImage!.transformed(by: CGAffineTransform(scaleX: 14, y: 14))
    let cg = CIContext().createCGImage(qr, from: qr.extent)!
    let size = CGFloat(cg.width)
    ctx.interpolationQuality = .none
    ctx.draw(cg, in: CGRect(x: (CGFloat(receiptWidth) - size) / 2, y: 120, width: size, height: size))
}
write(qrReceipt, "receipt-qr.png", type: .png)

// 5. Small in-memory sources for the data-URI and raw-base64 tests (embedded in data-uri.ts):
//    a PNG data URI, a JPEG as raw base64 (it starts with "/9j/" — regression for sources
//    being mistaken for absolute paths), and a one-page PDF data URI.
func encoded(_ image: CGImage, type: UTType) -> String {
    let data = NSMutableData()
    let dest = CGImageDestinationCreateWithData(data as CFMutableData, type.identifier as CFString, 1, nil)!
    CGImageDestinationAddImage(dest, image, [kCGImageDestinationLossyCompressionQuality: 0.9] as CFDictionary)
    precondition(CGImageDestinationFinalize(dest), "failed to encode \(type)")
    return (data as Data).base64EncodedString()
}
let tinyPng = encoded(receiptImage([Line(left: "DATA URI OK", size: 60, bold: true, center: true)], width: 600, height: 200), type: .png)
let tinyJpeg = encoded(receiptImage([Line(left: "RAW BASE64 OK", size: 60, bold: true, center: true)], width: 700, height: 200), type: .jpeg)

let tinyPdfData = NSMutableData()
var tinyPdfBox = CGRect(x: 0, y: 0, width: 300, height: 120)
let tinyPdf = CGContext(consumer: CGDataConsumer(data: tinyPdfData as CFMutableData)!, mediaBox: &tinyPdfBox, nil)!
tinyPdf.beginPDFPage(nil)
drawLines([Line(left: "PDF DATA OK", size: 24, bold: true)], in: tinyPdf, width: 300, height: 120, margin: 20, top: 30)
tinyPdf.endPDFPage()
tinyPdf.closePDF()
let tinyPdfBase64 = (tinyPdfData as Data).base64EncodedString()

try """
// Generated by scripts/integration/generate-fixtures.swift — do not edit.
export const TINY_PNG_DATA_URI =
  'data:image/png;base64,\(tinyPng)';

/** Raw base64 (no data: prefix). JPEG base64 always starts with "/9j/". */
export const TINY_JPEG_BASE64 =
  '\(tinyJpeg)';

export const TINY_PDF_DATA_URI =
  'data:application/pdf;base64,\(tinyPdfBase64)';

""".write(to: outDir.appendingPathComponent("data-uri.ts"), atomically: true, encoding: .utf8)
print("wrote data-uri.ts")

// 6. Two-page invoice PDF (A4) with a bordered table on page 1 and the total on page 2.
let pdfURL = outDir.appendingPathComponent("invoice-2-pages.pdf")
var mediaBox = CGRect(x: 0, y: 0, width: 595, height: 842)
let pdf = CGContext(pdfURL as CFURL, mediaBox: &mediaBox, nil)!

pdf.beginPDFPage(nil)
drawLines([
    Line(left: "NORTHWIND SUPPLIES", size: 22, bold: true),
    Line(left: "INVOICE INV-2026-0042", size: 16, gap: 6),
    Line(left: "Date: 22.11.2026", size: 14, gap: 4),
], in: pdf, width: 595, height: 842, margin: 50, top: 50)
// Bordered 4x3 table: Item | Qty | Amount
let rows = [["Item", "Qty", "Amount"], ["Paper A4", "10", "45,00"], ["Toner", "2", "180,50"], ["Stapler", "1", "12,15"]]
let colX: [CGFloat] = [50, 330, 430, 545]
let rowH: CGFloat = 32
let tableTop: CGFloat = 842 - 200
pdf.setStrokeColor(CGColor(gray: 0, alpha: 1))
pdf.setLineWidth(1)
for r in 0...rows.count {
    let y = tableTop - CGFloat(r) * rowH
    pdf.move(to: CGPoint(x: colX.first!, y: y)); pdf.addLine(to: CGPoint(x: colX.last!, y: y))
}
for x in colX {
    pdf.move(to: CGPoint(x: x, y: tableTop)); pdf.addLine(to: CGPoint(x: x, y: tableTop - CGFloat(rows.count) * rowH))
}
pdf.strokePath()
let gc = NSGraphicsContext(cgContext: pdf, flipped: false)
NSGraphicsContext.saveGraphicsState(); NSGraphicsContext.current = gc
for (r, row) in rows.enumerated() {
    for (c, cell) in row.enumerated() {
        let attrs: [NSAttributedString.Key: Any] = [.font: font(14, bold: r == 0), .foregroundColor: NSColor.black]
        NSAttributedString(string: cell, attributes: attrs)
            .draw(at: CGPoint(x: colX[c] + 8, y: tableTop - CGFloat(r + 1) * rowH + 9))
    }
}
NSGraphicsContext.restoreGraphicsState()
pdf.endPDFPage()

pdf.beginPDFPage(nil)
drawLines([
    Line(left: "PAGE TWO SUMMARY", size: 22, bold: true),
    Line(left: "Subtotal", right: "237,65", size: 16, gap: 20),
    Line(left: "MwSt 19%", right: "45,15", size: 16),
    Line(left: "GESAMTBETRAG EUR", right: "282,80", size: 18, bold: true, gap: 10),
], in: pdf, width: 595, height: 842, margin: 50, top: 50)
pdf.endPDFPage()
pdf.closePDF()
print("wrote invoice-2-pages.pdf")

