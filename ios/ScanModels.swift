import Foundation

/** Describes which OCR engine and configuration produced a ScanResult. */
public struct ScanMetadata {
    /// Platform identifier. Always "ios".
    public let platform: String
    /// OCR version requested (1 = Raw, 2 = Heuristic / RecognizeDocuments on iOS 26+).
    public let textVersion: Int
    /// Image filter that was applied to the image before OCR.
    public let filter: String
    /// The specific OCR engine used, or "none" if OCR was not requested.
    /// - "RecognizeDocumentsRequest": iOS 26+ native document understanding (V2).
    /// - "VNRecognizeTextRequest": Vision framework text request (V1 or V2 on iOS < 26).
    /// - "none": OCR was not performed (includeText was false).
    public let ocrEngine: String

    var dictionary: [String: Any] {
        ["platform": platform, "textVersion": textVersion, "filter": filter, "ocrEngine": ocrEngine]
    }
}

/** Represents the geometric bounds of a text block in normalized coordinates (0.0 - 1.0), top-left origin. */
public struct Frame {
    /// Horizontal position of the top-left corner.
    public let x: Double
    /// Vertical position of the top-left corner.
    public let y: Double
    /// Width of the bounding box.
    public let width: Double
    /// Height of the bounding box.
    public let height: Double

    /** Converts a Vision rect (normalized, bottom-left origin) to a top-left-origin frame. */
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

/** Represents a recognized block of text with its position and confidence level. */
public struct TextBlock {
    /// The recognized text string.
    public let text: String
    /// The bounding box of the text.
    public let frame: Frame
    /// The confidence level of the recognition (0.0 - 1.0).
    public let confidence: Double?

    var dictionary: [String: Any] {
        var dict: [String: Any] = ["text": text, "frame": frame.dictionary]
        if let confidence = confidence { dict["confidence"] = confidence }
        return dict
    }
}

/* ------------------------------------------------------------------------- */
/* iOS 26+ document structure                                                */
/* ------------------------------------------------------------------------- */

public struct DocumentTableCell {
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

public struct DocumentTable {
    let frame: Frame
    let rowCount: Int
    let columnCount: Int
    let cells: [DocumentTableCell]

    var dictionary: [String: Any] {
        ["frame": frame.dictionary, "rowCount": rowCount, "columnCount": columnCount,
         "cells": cells.map { $0.dictionary }]
    }
}

public struct DocumentListItem {
    let text: String
    let marker: String
    let frame: Frame

    var dictionary: [String: Any] {
        ["text": text, "marker": marker, "frame": frame.dictionary]
    }
}

public struct DocumentList {
    let frame: Frame
    let items: [DocumentListItem]

    var dictionary: [String: Any] {
        ["frame": frame.dictionary, "items": items.map { $0.dictionary }]
    }
}

public struct DocumentBarcode {
    let payload: String?
    let symbology: String
    let frame: Frame

    var dictionary: [String: Any] {
        var dict: [String: Any] = ["symbology": symbology, "frame": frame.dictionary]
        if let payload = payload { dict["payload"] = payload }
        return dict
    }
}

public struct DetectedData {
    /// One of the `DetectedDataType` raw values on the JS side.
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

public struct DocumentStructure {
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

/** Output of a text recognizer for one page. */
public struct RecognitionOutput {
    public let text: String
    public let blocks: [TextBlock]
    public let structure: DocumentStructure?
}

/* ------------------------------------------------------------------------- */
/* Result                                                                    */
/* ------------------------------------------------------------------------- */

/** Represents the final result of a processed page. */
public struct ScanResult {
    public let uri: String?
    public let mimeType: String?
    public let size: Int?
    public let width: Int
    public let height: Int
    public let sourceIndex: Int
    public let pageIndex: Int
    public let base64: String?
    public let text: String?
    public let blocks: [TextBlock]?
    public let structure: DocumentStructure?
    public let metadata: ScanMetadata

    /** Converts the struct to a Dictionary for the React Native bridge. */
    public var dictionary: [String: Any] {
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
