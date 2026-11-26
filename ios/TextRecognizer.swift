import Foundation
import Vision
import UIKit
#if canImport(DataDetection)
import DataDetection
#endif

/**
 A robust utility class for performing Optical Character Recognition (OCR)
 using Apple's Vision framework. Everything runs on the device.

 Acts as a Facade delegating to versioned implementations:
 - TextRecognizerV1 (Raw)
 - TextRecognizerV2 (Heuristic, or native document understanding on iOS 26+)
 */
public class TextRecognizer {

  /**
   Extracts text from an image using Apple's Vision Framework.

   - Parameter image: Upright (`.up`) `UIImage` to process.
   - Parameter config: Engine version and recognition settings.
   - Returns: Structured text, blocks and (iOS 26+, if requested) document structure.
   */
  public static func recognizeText(from image: UIImage, config: RecognitionConfig) async -> RecognitionOutput? {

      guard let cgImage = image.cgImage else {
        Logger.warn("Could not retrieve CGImage from input.")
        return nil
      }

      /* iOS 26+: Use RecognizeDocumentsRequest for V2 — native document structure, no heuristics needed */
      if config.version == 2, #available(iOS 26.0, *) {
          return await recognizeWithDocumentRequest(cgImage: cgImage, config: config)
      }

      /* Configure the Vision Request */
      let request = VNRecognizeTextRequest()
      request.recognitionLevel = .accurate

      /*
       V1 (Raw) uses standard language correction for general text.
       V2 (Heuristic) disables it to preserve document layout and prevent over-merging.
       */
      request.usesLanguageCorrection = config.languageCorrection ?? (config.version == 1)

      /* Filter out noise and tiny text artifacts */
      request.minimumTextHeight = 0.01

      if !config.languages.isEmpty {
          request.recognitionLanguages = config.languages
          request.automaticallyDetectsLanguage = false
      } else {
          /* Automatic language detection for multilingual documents */
          request.automaticallyDetectsLanguage = true
      }
      if !config.customWords.isEmpty {
          request.customWords = config.customWords
      }

      let handler = VNImageRequestHandler(cgImage: cgImage, orientation: .up, options: [:])

      do {
        /* Perform text recognition — blocking CPU-bound call, safe on background task */
        try handler.perform([request])

        guard let observations = request.results else {
          Logger.info("No text found in image.")
          return nil
        }

        let result = config.version == 1
            ? TextRecognizerV1.recognize(observations)
            : TextRecognizerV2.recognize(observations)
        return RecognitionOutput(text: result.text, blocks: result.blocks, structure: nil)

      } catch {
        Logger.error("Text recognition request failed: \(error.localizedDescription)")
        return nil
      }
  }

  /**
   Returns the name of the OCR engine that will be used for the given version on the current OS.
   Used by ImageProcessor to populate ScanResult metadata.
   */
  public static func engineName(for version: Int) -> String {
      if version == 2, #available(iOS 26.0, *) {
          return "RecognizeDocumentsRequest"
      }
      return "VNRecognizeTextRequest"
  }

  /**
   iOS 26+ path using RecognizeDocumentsRequest.
   Returns native document structure (paragraphs) mapped to the same
   (text, blocks) format used by the heuristic path, so callers see no difference.
   One block per paragraph — for structured documents each paragraph is typically one visual line.
   */
  @available(iOS 26.0, *)
  private static func recognizeWithDocumentRequest(cgImage: CGImage, config: RecognitionConfig) async -> RecognitionOutput? {
      do {
          var request = RecognizeDocumentsRequest()
          if !config.languages.isEmpty {
              request.textRecognitionOptions.recognitionLanguages = config.languages.map { Locale.Language(identifier: $0) }
              request.textRecognitionOptions.automaticallyDetectLanguage = false
          }
          if !config.customWords.isEmpty {
              request.textRecognitionOptions.customWords = config.customWords
          }
          if let correction = config.languageCorrection {
              request.textRecognitionOptions.useLanguageCorrection = correction
          }
          /* Barcode detection only costs time when the caller asked for structure.
             (All supported symbologies are on by default.) */
          request.barcodeDetectionOptions.enabled = config.includeStructure

          let observations = try await request.perform(on: cgImage, orientation: .up)

          guard let document = observations.first?.document else {
              Logger.info("No document structure found in image.")
              return nil
          }

          var lines: [String] = []
          var blocks: [TextBlock] = []

          for paragraph in document.paragraphs {
              let paragraphText = paragraph.transcript
              lines.append(paragraphText)
              blocks.append(TextBlock(
                  text: paragraphText,
                  frame: frame(of: paragraph.boundingRegion),
                  confidence: averageConfidence(paragraph.lines)
              ))
          }

          let text = lines.isEmpty ? "" : lines.joined(separator: "\n") + "\n"
          let structure = config.includeStructure ? await extractStructure(from: document) : nil
          return RecognitionOutput(text: text, blocks: blocks, structure: structure)

      } catch {
          Logger.error("RecognizeDocumentsRequest failed: \(error.localizedDescription)")
          return nil
      }
  }

  /* ----------------------------------------------------------------------- */
  /* iOS 26+ structure extraction                                            */
  /* ----------------------------------------------------------------------- */

  /** Converts a Vision region (normalized, bottom-left origin) to a top-left frame. */
  @available(iOS 26.0, *)
  private static func frame(of region: NormalizedRegion) -> Frame {
      return Frame(visionRect: region.boundingBox.cgRect)
  }

  /** Mean of the line confidences, or nil when there are no lines. */
  @available(iOS 26.0, *)
  private static func averageConfidence(_ lines: [RecognizedTextObservation]) -> Double? {
      guard !lines.isEmpty else { return nil }
      return lines.reduce(0.0) { $0 + Double($1.confidence) } / Double(lines.count)
  }

  @available(iOS 26.0, *)
  private static func extractStructure(from document: DocumentObservation.Container) async -> DocumentStructure {
      let tables = document.tables.map { table -> DocumentTable in
          var cells: [DocumentTableCell] = []
          var seen = Set<[Int]>()
          for row in table.rows {
              for cell in row {
                  /* A spanning cell is repeated in every row/column it covers — keep its first occurrence. */
                  let key = [cell.rowRange.lowerBound, cell.columnRange.lowerBound]
                  guard seen.insert(key).inserted else { continue }
                  cells.append(DocumentTableCell(
                      text: cell.content.text.transcript,
                      row: cell.rowRange.lowerBound,
                      column: cell.columnRange.lowerBound,
                      rowSpan: cell.rowRange.count,
                      columnSpan: cell.columnRange.count,
                      frame: frame(of: cell.content.boundingRegion)
                  ))
              }
          }
          return DocumentTable(
              frame: frame(of: table.boundingRegion),
              rowCount: table.rows.count,
              columnCount: table.columns.count,
              cells: cells
          )
      }

      let lists = document.lists.map { list in
          DocumentList(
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

      let barcodes = document.barcodes.map { barcode in
          DocumentBarcode(
              payload: barcode.payloadString,
              symbology: String(describing: barcode.symbology),
              frame: Frame(visionRect: barcode.boundingBox.cgRect)
          )
      }

      return DocumentStructure(
          title: document.title?.transcript,
          tables: tables,
          lists: lists,
          barcodes: barcodes,
          detectedData: detectedData(in: document.text)
      )
  }

  /** Maps Vision's data-detector matches to plain values. */
  @available(iOS 26.0, *)
  private static func detectedData(in text: DocumentObservation.Container.Text) -> [DetectedData] {
      let transcript = text.transcript
      return text.detectedData.map { item in
          let match = item.match
          let matchedText = match.range.map { String(transcript[$0]) } ?? ""
          var type = "other"
          var value: String?
          var currency: String?

          switch match.details {
          case .moneyAmount(let money):
              type = "money"
              value = decimalString(money.amount)
              /* Locale.Currency identifiers can be lowercase ("gbp"); ISO 4217 is uppercase. */
              currency = money.currency.identifier.uppercased()
          case .calendarEvent(let event):
              type = "date"
              value = event.startDate.map { isoString($0, timeZone: event.startTimeZone, allDay: event.allDay) }
          case .phoneNumber(let phone):
              type = "phoneNumber"
              value = phone.phoneNumber
          case .emailAddress(let email):
              type = "emailAddress"
              value = email.emailAddress
          case .postalAddress(let address):
              type = "postalAddress"
              value = address.fullAddress
          case .link(let link):
              type = "link"
              value = link.url.absoluteString
          case .measurement(let measurement):
              type = "measurement"
              value = String(measurement.value)
          case .flightNumber(let flight):
              type = "flightNumber"
              value = "\(flight.airlineCode)\(flight.flightNumber)"
          case .shipmentTrackingNumber(let shipment):
              type = "trackingNumber"
              value = shipment.trackingNumber
          case .paymentIdentifier(let payment):
              type = "paymentIdentifier"
              value = payment.identifier
          @unknown default:
              type = "other"
          }

          return DetectedData(
              type: type,
              text: matchedText,
              value: value,
              currency: currency,
              frame: frame(of: item.boundingRegion)
          )
      }
  }

  /** Formats a Decimal as a plain decimal string with at least two fraction digits ("46.20"). */
  private static func decimalString(_ amount: Decimal) -> String {
      let formatter = NumberFormatter()
      formatter.locale = Locale(identifier: "en_US_POSIX")
      formatter.numberStyle = .decimal
      formatter.usesGroupingSeparator = false
      formatter.minimumFractionDigits = 2
      formatter.maximumFractionDigits = 4
      return formatter.string(from: amount as NSDecimalNumber) ?? "\(amount)"
  }

  /** ISO 8601: date only for all-day matches, otherwise local date-time without offset. */
  private static func isoString(_ date: Date, timeZone: TimeZone?, allDay: Bool) -> String {
      let formatter = DateFormatter()
      formatter.locale = Locale(identifier: "en_US_POSIX")
      formatter.calendar = Calendar(identifier: .gregorian)
      formatter.timeZone = timeZone ?? .current
      formatter.dateFormat = allDay ? "yyyy-MM-dd" : "yyyy-MM-dd'T'HH:mm:ss"
      return formatter.string(from: date)
  }
}
