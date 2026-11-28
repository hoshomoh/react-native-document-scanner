import Foundation
import Vision
import DataDetection

/**
 Turns Vision / DataDetection values into the plain strings sent to
 JavaScript. Every output format here is part of the public contract
 (see `DetectedDataType` and `DocumentBarcode` in NativeDocumentScanner.ts).
 */
@available(iOS 26.0, *)
enum DetectedDataFormatter {

    /** Type name, normalized value and currency of one data-detector match. */
    static func value(of details: DataDetector.Match.SemanticDetails)
        -> (type: String, value: String?, currency: String?) {
        switch details {
        case .moneyAmount(let money):
            /* Locale.Currency identifiers can be lowercase ("gbp"); ISO 4217 is uppercase. */
            return ("money", decimalString(money.amount), money.currency.identifier.uppercased())
        case .calendarEvent(let event):
            return ("date", event.startDate.map { isoDate($0, timeZone: event.startTimeZone, dateOnly: event.allDay) }, nil)
        case .phoneNumber(let phone):
            return ("phoneNumber", phone.phoneNumber, nil)
        case .emailAddress(let email):
            return ("emailAddress", email.emailAddress, nil)
        case .postalAddress(let address):
            return ("postalAddress", address.fullAddress, nil)
        case .link(let link):
            return ("link", link.url.absoluteString, nil)
        case .measurement(let measurement):
            /* The unit is not exposed as a single value (possibleDimensions); only the number is sent. */
            return ("measurement", decimalString(Decimal(measurement.value), minimumFractionDigits: 0), nil)
        case .flightNumber(let flight):
            /* Vision gives the number as an Int, so leading zeros (BA0123) are not preserved. */
            return ("flightNumber", "\(flight.airlineCode)\(flight.flightNumber)", nil)
        case .shipmentTrackingNumber(let shipment):
            return ("trackingNumber", shipment.trackingNumber, nil)
        case .paymentIdentifier(let payment):
            return ("paymentIdentifier", payment.identifier, nil)
        @unknown default:
            return ("other", nil, nil)
        }
    }

    /**
     A decimal as plain text with `.` as separator and at least
     `minimumFractionDigits` fraction digits: 7.3 → "7.30", -12 → "-12.00".
     Never goes through a binary floating-point value.
     */
    static func decimalString(_ amount: Decimal, minimumFractionDigits: Int = 2) -> String {
        let plain = NSDecimalNumber(decimal: amount).stringValue  // locale-independent, no exponent
        let parts = plain.split(separator: ".", maxSplits: 1).map(String.init)
        let fraction = parts.count > 1 ? parts[1] : ""
        guard minimumFractionDigits > 0 || !fraction.isEmpty else { return parts[0] }
        let padded = fraction.padding(toLength: max(minimumFractionDigits, fraction.count), withPad: "0", startingAt: 0)
        return "\(parts[0]).\(padded)"
    }

    /**
     ISO 8601 without offset: `2026-11-22` for all-day matches, else
     `2026-11-22T14:32:00`. Uses the match's time zone, else the device's.
     */
    static func isoDate(_ date: Date, timeZone: TimeZone?, dateOnly: Bool) -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone ?? .current
        let c = calendar.dateComponents([.year, .month, .day, .hour, .minute, .second], from: date)
        let day = String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
        guard !dateOnly else { return day }
        return day + String(format: "T%02d:%02d:%02d", c.hour ?? 0, c.minute ?? 0, c.second ?? 0)
    }

    /** Stable public name of a barcode symbology (e.g. "qr", "ean13"). */
    static func name(of symbology: BarcodeSymbology) -> String {
        switch symbology {
        case .aztec: return "aztec"
        case .code39: return "code39"
        case .code39Checksum: return "code39Checksum"
        case .code39FullASCII: return "code39FullASCII"
        case .code39FullASCIIChecksum: return "code39FullASCIIChecksum"
        case .code93: return "code93"
        case .code93i: return "code93i"
        case .code128: return "code128"
        case .dataMatrix: return "dataMatrix"
        case .ean8: return "ean8"
        case .ean13: return "ean13"
        case .i2of5: return "i2of5"
        case .i2of5Checksum: return "i2of5Checksum"
        case .itf14: return "itf14"
        case .pdf417: return "pdf417"
        case .qr: return "qr"
        case .upce: return "upce"
        case .codabar: return "codabar"
        case .gs1DataBar: return "gs1DataBar"
        case .gs1DataBarExpanded: return "gs1DataBarExpanded"
        case .gs1DataBarLimited: return "gs1DataBarLimited"
        case .microPDF417: return "microPDF417"
        case .microQR: return "microQR"
        case .msiPlessey: return "msiPlessey"
        @unknown default: return "unknown"
        }
    }
}
