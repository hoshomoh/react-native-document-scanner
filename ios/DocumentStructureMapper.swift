import Foundation
import Vision
import DataDetection

/**
 Converts an iOS 26 `DocumentObservation` into the plain `DocumentStructure`
 sent to JavaScript: tables, lists, barcodes and detected data.
 */
@available(iOS 26.0, *)
enum DocumentStructureMapper {

    static func structure(of document: DocumentObservation.Container) -> DocumentStructure {
        return DocumentStructure(
            title: document.title?.transcript,
            tables: document.tables.map(table),
            lists: document.lists.map(list),
            barcodes: document.barcodes.map(barcode),
            detectedData: detectedData(in: document.text)
        )
    }

    /** Converts a Vision region (normalized, bottom-left origin) to a top-left frame. */
    static func frame(of region: NormalizedRegion) -> Frame {
        return Frame(visionRect: region.boundingBox.cgRect)
    }

    /* ----------------------------------------------------------------------- */

    private static func table(_ table: DocumentObservation.Container.Table) -> DocumentTable {
        /* A spanning cell is repeated in every row it covers; keep its first occurrence. */
        var seen = Set<CellPosition>()
        let cells = table.rows.joined().compactMap { cell -> DocumentTableCell? in
            let position = CellPosition(row: cell.rowRange.lowerBound, column: cell.columnRange.lowerBound)
            guard seen.insert(position).inserted else { return nil }
            return DocumentTableCell(
                text: cell.content.text.transcript,
                row: position.row,
                column: position.column,
                rowSpan: cell.rowRange.count,
                columnSpan: cell.columnRange.count,
                frame: frame(of: cell.content.boundingRegion)
            )
        }
        return DocumentTable(
            frame: frame(of: table.boundingRegion),
            rowCount: table.rows.count,
            columnCount: table.columns.count,
            cells: cells
        )
    }

    private struct CellPosition: Hashable {
        let row: Int
        let column: Int
    }

    private static func list(_ list: DocumentObservation.Container.List) -> DocumentList {
        return DocumentList(
            frame: frame(of: list.boundingRegion),
            items: list.items.map { item in
                DocumentListItem(
                    text: item.itemString,
                    marker: item.markerString,
                    frame: frame(of: item.content.boundingRegion)
                )
            }
        )
    }

    private static func barcode(_ barcode: BarcodeObservation) -> DocumentBarcode {
        return DocumentBarcode(
            payload: barcode.payloadString,
            symbology: DetectedDataFormatter.name(of: barcode.symbology),
            frame: Frame(visionRect: barcode.boundingBox.cgRect)
        )
    }

    /* ----------------------------------------------------------------------- */
    /* Detected data                                                           */
    /* ----------------------------------------------------------------------- */

    private static func detectedData(in text: DocumentObservation.Container.Text) -> [DetectedData] {
        let transcript = text.transcript
        return text.detectedData.map { item in
            let value = DetectedDataFormatter.value(of: item.match.details)
            return DetectedData(
                type: value.type,
                text: matchedText(item.match.range, in: transcript),
                value: value.value,
                currency: value.currency,
                frame: frame(of: item.boundingRegion)
            )
        }
    }

    /** The matched substring, or "" if the range does not fit the transcript. */
    private static func matchedText(_ range: Range<String.Index>?, in transcript: String) -> String {
        guard let range = range,
              range.lowerBound >= transcript.startIndex,
              range.upperBound <= transcript.endIndex else { return "" }
        return String(transcript[range])
    }
}
