import Foundation

struct ScanMetadata {
    let platform: String
    let textVersion: Int
    let filter: String
    let ocrEngine: String

    var dictionary: [String: Any] {
        ["platform": platform, "textVersion": textVersion, "filter": filter, "ocrEngine": ocrEngine]
    }
}

/** Normalized 0–1, top-left origin. */
struct Frame {
    let x: Double
    let y: Double
    let width: Double
    let height: Double

    /** Normalized, bottom-left origin. */
    init(visionRect box: CGRect) {
        self.x = Double(box.origin.x)
        self.y = Double(1.0 - box.origin.y - box.size.height)
        self.width = Double(box.size.width)
        self.height = Double(box.size.height)
    }

    init(x: Double, y: Double, width: Double, height: Double) {
        self.x = x
        self.y = y
        self.width = width
        self.height = height
    }

    var dictionary: [String: Any] {
        ["x": x, "y": y, "width": width, "height": height]
    }
}

struct TextBlock {
    let text: String
    let frame: Frame
    /// 0–1.
    let confidence: Double?

    var dictionary: [String: Any] {
        var dict: [String: Any] = ["text": text, "frame": frame.dictionary]
        if let confidence = confidence { dict["confidence"] = confidence }
        return dict
    }
}

struct DocumentTableCell {
    let text: String
    let row: Int
    let column: Int
    let rowSpan: Int
    let columnSpan: Int
    let frame: Frame

    var dictionary: [String: Any] {
        ["text": text, "row": row, "column": column, "rowSpan": rowSpan,
         "columnSpan": columnSpan, "frame": frame.dictionary]
    }
}

struct DocumentTable {
    let frame: Frame
    let rowCount: Int
    let columnCount: Int
    let cells: [DocumentTableCell]

    var dictionary: [String: Any] {
        ["frame": frame.dictionary, "rowCount": rowCount, "columnCount": columnCount,
         "cells": cells.map { $0.dictionary }]
    }
}

struct DocumentListItem {
    let text: String
    let marker: String
    let frame: Frame

    var dictionary: [String: Any] {
        ["text": text, "marker": marker, "frame": frame.dictionary]
    }
}

struct DocumentList {
    let frame: Frame
    let items: [DocumentListItem]

    var dictionary: [String: Any] {
        ["frame": frame.dictionary, "items": items.map { $0.dictionary }]
    }
}

struct DocumentBarcode {
    let payload: String?
    let symbology: String
    let frame: Frame

    var dictionary: [String: Any] {
        var dict: [String: Any] = ["symbology": symbology, "frame": frame.dictionary]
        if let payload = payload { dict["payload"] = payload }
        return dict
    }
}

struct DetectedData {
    /// A JS `DetectedDataType` raw value.
    let type: String
    let text: String
    let value: String?
    let currency: String?
    let frame: Frame

    var dictionary: [String: Any] {
        var dict: [String: Any] = ["type": type, "text": text, "frame": frame.dictionary]
        if let value = value { dict["value"] = value }
        if let currency = currency { dict["currency"] = currency }
        return dict
    }
}

struct DocumentStructure {
    let title: String?
    let tables: [DocumentTable]
    let lists: [DocumentList]
    let barcodes: [DocumentBarcode]
    let detectedData: [DetectedData]

    var dictionary: [String: Any] {
        var dict: [String: Any] = [
            "tables": tables.map { $0.dictionary },
            "lists": lists.map { $0.dictionary },
            "barcodes": barcodes.map { $0.dictionary },
            "detectedData": detectedData.map { $0.dictionary },
        ]
        if let title = title { dict["title"] = title }
        return dict
    }
}

/** Raw values must match JS `OcrEngine`. */
enum OcrEngineName: String {
    case recognizeDocuments = "RecognizeDocumentsRequest"
    case visionTextRequest = "VNRecognizeTextRequest"
    case none = "none"
}

struct RecognitionOutput {
    let text: String
    let blocks: [TextBlock]
    let structure: DocumentStructure?
    let engine: OcrEngineName
}

struct ScanResult {
    let uri: String?
    let mimeType: String?
    let size: Int?
    let width: Int
    let height: Int
    let sourceIndex: Int
    let pageIndex: Int
    let base64: String?
    let text: String?
    let blocks: [TextBlock]?
    let structure: DocumentStructure?
    let metadata: ScanMetadata

    var dictionary: [String: Any] {
        var dict: [String: Any] = [
            "width": width,
            "height": height,
            "sourceIndex": sourceIndex,
            "pageIndex": pageIndex,
            "metadata": metadata.dictionary,
        ]
        if let uri = uri { dict["uri"] = uri }
        if let mimeType = mimeType { dict["mimeType"] = mimeType }
        if let size = size { dict["size"] = size }
        if let base64 = base64 { dict["base64"] = base64 }
        if let text = text { dict["text"] = text }
        if let blocks = blocks { dict["blocks"] = blocks.map { $0.dictionary } }
        if let structure = structure { dict["structure"] = structure.dictionary }
        return dict
    }
}
