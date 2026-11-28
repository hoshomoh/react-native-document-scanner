# react-native-document-scanner

A React Native library for scanning documents and reading them on the device: the system document scanner, image filters, OCR, PDF pages, iOS 26 document structure (tables, barcodes, detected data) and a receipt parser. Built for structured documents like receipts, invoices and forms.

## Features

- 📸 **Document scanning** with the system scanners: VisionKit on iOS, ML Kit Document Scanner on Android (auto-detection, perspective correction, multi-page).
- 🖼️ **Gallery photos, files and PDFs**: `processDocuments` takes `file://`, Android `content://`, data URIs and base64, and renders every PDF page.
- 📝 **Dual-engine OCR**: raw platform output (V1) or layout-preserving extraction (V2, default).
- 🧾 **Receipt fields**: `parseReceipt` reads total, currency, merchant, date and time, with a confidence and the source blocks for each field. Pure JS, unit-testable.
- 🧱 **Document structure (iOS 26+)**: tables with cells, lists, barcodes/QR codes and detected data (money, dates, phone numbers…).
- 📐 **File details**: every result has `mimeType`, byte `size`, pixel `width`/`height`, and `sourceIndex`/`pageIndex`.
- 🔒 **On-device only**: no network requests, no model downloads for OCR — see [On-device processing](#on-device-processing).
- 🚀 **TurboModule** for the React Native New Architecture, identical coordinate system and error codes on both platforms.

## Platform Support

| Feature            | iOS (16+)                                       | Android (API 24+)                                                    |
| ------------------ | ----------------------------------------------- | -------------------------------------------------------------------- |
| Document scanning  | VisionKit document camera                       | ML Kit Document Scanner (Google Play services)                       |
| OCR                | Vision (`RecognizeDocumentsRequest` on iOS 26+) | ML Kit Text Recognition, bundled Latin model                         |
| PDF input          | CoreGraphics                                    | `PdfRenderer`                                                        |
| Document structure | iOS 26+                                         | —                                                                    |
| Coordinate origin  | **Top-left**                                    | **Top-left**                                                         |
| 16 KB memory pages | n/a                                             | ✅ native libraries 16 KB aligned (arm64-v8a and x86_64, CI-checked) |

---

## On-device processing

**All processing happens on the device; the package makes no network requests.**

- **iOS**: VisionKit and Vision only. Text recognition, document structure and data detection use models that ship with iOS.
- **Android OCR**: the ML Kit text recognition model is **bundled** into your app (`com.google.mlkit:text-recognition`). It works offline from first launch; nothing is downloaded.
- **Remote sources are refused**: `processDocuments` only reads local sources; `http(s)://` and any other URI scheme are rejected with `INVALID_SOURCE` before anything is opened.
- **No permissions**: the library's Android manifest declares no permissions (not even CAMERA: ML Kit's scanner uses Google Play services' camera permission).

Two things outside the library's control on Android:

1. **ML Kit Document Scanner** (`scanDocuments`) exists only as a Google Play services module: Play services downloads its UI and models on the device (before first use, or at install time). It needs a device with at least 1.7 GB RAM. `processDocuments` does not use it.
2. **ML Kit usage metrics.** Per [Google's ML Kit terms](https://developers.google.com/ml-kit/terms), images, text and OCR results never leave the device, but ML Kit "send[s] metrics about the performance and utilization of the APIs in your app to Google" (device model, OS version, app package, latency, error codes — see [the data disclosure](https://developers.google.com/ml-kit/android-data-disclosure)). Google documents no switch to turn this off, and the logging library (`com.google.android.datatransport`) cannot be excluded: ML Kit loads it on every OCR call. It also declares `INTERNET` and `ACCESS_NETWORK_STATE`, so they appear in your merged manifest. If your app must not reach the network at all, remove those permissions in your app — nothing can then leave the device, and OCR keeps working (this is exactly how the integration suite runs). If you keep them, Google's terms make you responsible for telling users about these metrics:

   ```xml
   <!-- android/app/src/main/AndroidManifest.xml (add xmlns:tools="http://schemas.android.com/tools" to <manifest>) -->
   <uses-permission android:name="android.permission.INTERNET" tools:node="remove" />
   <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" tools:node="remove" />
   ```

   With Expo: `"android": { "blockedPermissions": ["android.permission.INTERNET", "android.permission.ACCESS_NETWORK_STATE"] }` in `app.json`. Keep `INTERNET` in debug builds if you use Metro over Wi-Fi.

---

## Installation

```sh
yarn add @hoshomoh/react-native-document-scanner
# or
npm install @hoshomoh/react-native-document-scanner
```

Requires the New Architecture (React Native 0.84+). Tested with React Native 0.88.

### iOS Setup

```sh
cd ios && pod install
```

Add the camera usage description to `ios/<YourApp>/Info.plist`. Without it the app crashes when the scanner opens:

```xml
<key>NSCameraUsageDescription</key>
<string>This app uses the camera to scan documents.</string>
```

### Android Setup

No setup required.

The bundled text recognition model adds about **4 MB per CPU architecture** to your app (with an Android App Bundle, each user downloads only their device's architecture). To use the ~260 KB unbundled model instead — which Google Play services downloads on the device before first use — set this in your app's `android/build.gradle`:

```groovy
ext {
  bundledTextRecognition = false
}
```

With the unbundled model, also ask Play to download it at install time instead of on first use (until it arrives, OCR rejects with `OPERATION_FAILED`), in your app's `AndroidManifest.xml` inside `<application>`:

```xml
<meta-data android:name="com.google.mlkit.vision.DEPENDENCIES" android:value="ocr" />
```

### Expo

Works in Expo development builds and EAS builds (not Expo Go); no config plugin is needed — autolinking and Codegen pick the module up (checked with an Expo SDK 58 `expo prebuild` app building for iOS and Android). Add the camera description through `app.json`:

```json
{
  "expo": {
    "ios": { "infoPlist": { "NSCameraUsageDescription": "Scan receipts" } }
  }
}
```

---

## Usage

### 1. Scan documents (camera UI)

```typescript
import {
  scanDocuments,
  isCancelError,
  Filter,
  ScannerMode,
} from '@hoshomoh/react-native-document-scanner';

try {
  const pages = await scanDocuments({
    maxPageCount: 5,
    includeText: true,
    filter: Filter.OCR_OPTIMIZED,
    scannerMode: ScannerMode.FULL, // Android only
  });
} catch (e) {
  if (isCancelError(e)) {
    // The user closed the scanner — not an error.
  } else {
    throw e;
  }
}
```

### 2. Process gallery photos, files and PDFs

```typescript
import { processDocuments } from '@hoshomoh/react-native-document-scanner';

const results = await processDocuments({
  images: [
    photoUri, // file:// from expo-image-picker / react-native-image-picker, or Android content://
    pdfUri, // a PDF: one result per page
  ],
});

for (const r of results) {
  console.log(
    r.sourceIndex,
    r.pageIndex,
    r.mimeType,
    r.size,
    r.width,
    r.height
  );
}
```

Accepted sources:

| Source                                                    | iOS                                             | Android |
| --------------------------------------------------------- | ----------------------------------------------- | ------- |
| `file://` URI or absolute path (image or PDF)             | ✅                                              | ✅      |
| `content://` (photo picker, document picker)              | —                                               | ✅      |
| `android.resource://`                                     | —                                               | ✅      |
| `data:…;base64,` (image or PDF; other encodings rejected) | ✅                                              | ✅      |
| Raw base64 string                                         | ✅                                              | ✅      |
| `ph://` (Photos identifiers)                              | ❌ — pass the `file://` URI your picker returns | —       |
| `http(s)://` or any other scheme                          | ❌ never fetched                                | ❌      |

PDFs are detected from their content (`%PDF` in the first 1 KB), not the extension. Pages are rendered one at a time at 300 dpi (an A4 page is 2479 × 3508 px), capped at 16 MP per page, up to `maxPageCount` pages per PDF (0 or absent = all, max 100). Results come back in input order: one per image, one per PDF page. Photos with EXIF rotation (including mirrored) are processed upright; photos above 24 MP are downsampled.

If any source cannot be read, the promise rejects with `INVALID_SOURCE` and a message naming the source's index — before any OCR work starts.

Output files (`result.uri`) are written to the app's cache (Android) or temporary directory (iOS; encrypted while the device is locked) and belong to your app: copy the ones you keep and delete the rest. `processDocuments` reads any file your app can read, so only pass sources your app chose (a picker result, your own files) — never paths taken from untrusted input. Untrusted PDFs are parsed in your app's process by the platform PDF renderer.

### 3. Read receipt fields

```typescript
import {
  processDocuments,
  parseReceipt,
} from '@hoshomoh/react-native-document-scanner';

const [page] = await processDocuments({ images: [receiptUri] });
if (!page) return;
const receipt = parseReceipt(page);

receipt.total?.value; // "46.20"   — decimal string, never a float; refunds are negative ("-12.00")
receipt.currency?.value; // "USD"  — ISO 4217, only when printed
receipt.merchant?.value; // "GREENLEAF MARKET"
receipt.date?.value; // "2026-11-22"
receipt.time?.value; // "14:32"
receipt.total?.confidence; // 0–1
receipt.total?.sources; // [{ text, lineIndex, blockIndices }] → page.blocks[i]
```

`parseReceipt` accepts a `ScanResult`, `{ text, blocks }`, or a plain string. It handles comma and dot decimals with thousand separators (`46,20`, `1.234,56`, `1,234.56`, `1 234,56`), total keywords in English, German, Spanish, French and Turkish (`TOTAL`, `SUMME`, `ZU ZAHLEN`, `TOTAL À PAYER`, `IMPORTE`, `TOPLAM`, …) — choosing the total over subtotal, tax, cash and change lines — currency symbols and codes (`€`, `£`, `$`, `₦`, `₺`/`TL`, `EUR`, `NGN`, …) and dates like `22.11.2026`, `22/11/2026`, `2026-11-22`, `22.11.26`, `22 Nov 2026`. Ambiguous dates such as `03/04/2026` are read day-first unless the receipt is clearly American — `USD`/`US$` printed, or a US ZIP code or phone number; a bare `$` alone is not enough (Australia, Canada and Mexico use it too) and is reported as `USD` with lower confidence. Pass `{ dateOrder: DateOrder.MDY }` (or `DMY`, `YMD`) to force an order.

**Refunds:** a labelled total printed as negative — `-12.00`, `-$12.00`, `$-12.00`, `(12.00)`, `12.00-`, `12.00 CR` — is returned with a leading minus (`"-12.00"`). A minus between two numbers is subtraction, not a sign.

### 4. Document structure (iOS 26+)

```typescript
const [page] = await processDocuments({
  images: [invoiceUri],
  includeStructure: true,
});
if (!page) return;

page.structure?.tables[0]?.cells; // [{ text, row, column, rowSpan, columnSpan, frame }]
page.structure?.barcodes; // [{ payload: 'RCPT-…', symbology: 'qr', frame }]
page.structure?.detectedData; // [{ type: 'money', text: '£7.30', value: '7.30', currency: 'GBP', frame }, …]
```

`structure` is only present with `includeStructure: true` and `textVersion: 2` on iOS 26 or later. It is `undefined` on Android and older iOS. Vision's barcode detector does not run in the iOS Simulator, so `barcodes` is empty there; test barcodes on a device.

---

## API Reference

### Functions

| Function                                    | Description                                                                                  |
| ------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `scanDocuments(options?: ScanOptions)`      | Opens the system scanner. `Promise<ScanResult[]>`, one per page.                             |
| `processDocuments(options: ProcessOptions)` | Processes images and PDFs. `Promise<ScanResult[]>`, one per image / PDF page.                |
| `parseReceipt(input, options?)`             | Reads total, currency, merchant, date, time. Pure JS. Returns `ParsedReceipt`.               |
| `reconstructText(result, options?)`         | Re-renders `blocks` as column-aligned text. See [Text Reconstruction](#text-reconstruction). |
| `isCancelError(error)`                      | True when the user closed the scanner.                                                       |
| `isScannerError(error, code?)`              | True when `error` is a rejection from this module (optionally with a given code).            |

### Options

| Property               | Type          | Default                      | Description                                                                                                                                     |
| ---------------------- | ------------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `includeText`          | `boolean`     | scan `false`, process `true` | Run OCR and return `text` / `blocks`.                                                                                                           |
| `textVersion`          | `1 \| 2`      | `2`                          | OCR engine version (1 = raw, 2 = layout-preserving).                                                                                            |
| `filter`               | `FilterType`  | `color`                      | `color`, `grayscale`, `monochrome`, `denoise`, `sharpen`, `ocrOptimized`.                                                                       |
| `quality`              | `number`      | `1.0`                        | JPEG quality, 0.1–1.0 (lower values are raised to 0.1).                                                                                         |
| `format`               | `FormatType`  | `jpg`                        | Output file format (`jpg` or `png`).                                                                                                            |
| `includeBase64`        | `boolean`     | `false`                      | Also return the output file as base64.                                                                                                          |
| `includeStructure`     | `boolean`     | `false`                      | iOS 26+: add `structure` (tables, lists, barcodes, detected data).                                                                              |
| `recognitionLanguages` | `string[]`    | automatic                    | iOS: BCP 47 languages in priority order (e.g. `['de-DE', 'en-US']`). Android's bundled model reads all Latin-script languages.                  |
| `customWords`          | `string[]`    | —                            | iOS: words to prefer (shop names, product codes). Applied by Vision only with language correction on.                                           |
| `languageCorrection`   | `boolean`     | V1 on, V2 off                | iOS: override Vision's language correction.                                                                                                     |
| `maxPageCount`         | `number`      | `0` (all)                    | 1–100; `0` or absent = all (up to 100). Scan: pages kept (Android passes it to ML Kit; iOS keeps the first N). Process: pages rendered per PDF. |
| `scannerMode`          | `ScannerMode` | `FULL`                       | Scan, Android only: `FULL`, `BASE_WITH_FILTER`, `BASE`.                                                                                         |
| `galleryImportAllowed` | `boolean`     | `true`                       | Scan, Android only: offer gallery import inside the scanner.                                                                                    |
| `images`               | `string[]`    | **required**                 | Process only: sources, see the table above.                                                                                                     |

### Errors

Rejections carry `error.code` from `ScannerErrorCode`, the same on iOS and Android:

| Code                  | When                                                                                              |
| --------------------- | ------------------------------------------------------------------------------------------------- |
| `CANCELED`            | The user closed the scanner. Use `isCancelError(e)`.                                              |
| `NOT_SUPPORTED`       | No document camera (e.g. iOS Simulator) or the device is below ML Kit's requirements.             |
| `CONFIGURATION_ERROR` | Invalid options, e.g. an empty `images` array or an unsupported iOS `recognitionLanguages` entry. |
| `INVALID_SOURCE`      | A source could not be read; the message names its index.                                          |
| `OPERATION_FAILED`    | Anything else: the OCR engine failed, a file could not be written, or a scan is already open.     |

## Result Types

### `ScanResult`

| Property      | Type                | Description                                                              |
| :------------ | :------------------ | :----------------------------------------------------------------------- |
| `uri`         | `string`            | Local `file://` URI of the processed page image. Your app owns the file. |
| `mimeType`    | `string`            | `image/jpeg` or `image/png`.                                             |
| `size`        | `number`            | Size of the file at `uri`, in bytes.                                     |
| `width`       | `number`            | Image width in pixels.                                                   |
| `height`      | `number`            | Image height in pixels.                                                  |
| `sourceIndex` | `number`            | Index in `images` (process) or page number (scan).                       |
| `pageIndex`   | `number`            | Page within the source: the PDF page, otherwise `0`.                     |
| `text`        | `string`            | Full extracted text. V2 preserves the visual layout.                     |
| `blocks`      | `TextBlock[]`       | Text blocks in top-to-bottom order.                                      |
| `structure`   | `DocumentStructure` | iOS 26+ with `includeStructure`.                                         |
| `base64`      | `string`            | With `includeBase64`.                                                    |
| `metadata`    | `ScanMetadata`      | Platform, engine, filter and version used.                               |

### `TextBlock`

The coordinate system is **unified** across iOS and Android: normalized `0.0`–`1.0`, origin **top-left**, blocks in **top-to-bottom reading order**.

```typescript
interface TextBlock {
  text: string; // Content of the block
  confidence?: number; // 0.0–1.0, see "Confidence availability"
  frame: { x: number; y: number; width: number; height: number };
}
```

---

## OCR Engine Versions

The library provides two OCR extraction strategies via `textVersion`. For V1 and V2 (LineCluster path), every entry in `blocks` represents one visual line, and `blocks[i].text` corresponds to line `i` of `text`. On iOS 26+ V2 (`RecognizeDocumentsRequest`), blocks are paragraph-level — see the [Block Contract](#block-contract).

### Version 1 — Raw Output (`textVersion: 1`)

|                       | iOS                                                    | Android                                           |
| --------------------- | ------------------------------------------------------ | ------------------------------------------------- |
| **Engine**            | `VNRecognizeTextRequest` (language correction enabled) | ML Kit Text Recognition                           |
| **Block granularity** | One block per Vision observation (≈ one visual line)   | One block per ML Kit `TextLine`                   |
| **`text` field**      | Lines joined with `\n`, no trailing newline            | ML Kit's full recognized text                     |
| **Confidence**        | Always present (per observation)                       | Present when ML Kit provides element-level detail |
| **Best for**          | General prose, paragraphs, unstructured text           | General prose, paragraphs, unstructured text      |

### Version 2 — Heuristic Enhanced (`textVersion: 2`, default)

|                       | iOS (< 26)                                              | iOS 26+                                                | Android                                           |
| --------------------- | ------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------- |
| **Engine**            | `VNRecognizeTextRequest` (language correction disabled) | `RecognizeDocumentsRequest`                            | ML Kit Text Recognition                           |
| **Clustering**        | Word-level spatial clustering (LineCluster)             | Native document paragraphs                             | Word-level spatial clustering (LineCluster)       |
| **Block granularity** | One block per cluster (= one visual line)               | One block per paragraph (≈ one visual line)            | One block per cluster (= one visual line)         |
| **`text` field**      | Lines joined with `\n`, trailing newline included       | Paragraphs joined with `\n`, trailing newline included | Lines joined with `\n`, trailing newline included |
| **Confidence**        | Average across observations in the cluster              | Average of the paragraph's line confidences            | Average across word elements in the cluster       |
| **Multilingual**      | Automatic, or `recognitionLanguages`                    | Automatic, or `recognitionLanguages`                   | All Latin-script languages                        |
| **Best for**          | Receipts, invoices, tables, structured forms            | Receipts, invoices, tables, structured forms           | Receipts, invoices, tables, structured forms      |

### Block Contract

V1 and V2 (LineCluster path) guarantee **one `TextBlock` per visual line**, so `blocks` is a reliable source for overlay UIs.

> **iOS 26+ V2 note:** `RecognizeDocumentsRequest` returns one block per **paragraph**. For most single-column documents this equals one visual line, but multi-column rows (e.g. a receipt item name and its price) may appear as two blocks side by side. Use `reconstructText` to merge and column-align them, or `parseReceipt`, which groups blocks into rows itself.

#### Confidence availability

| Version       | iOS            | Android                                                        |
| ------------- | -------------- | -------------------------------------------------------------- |
| V1            | Always present | Present when ML Kit provides element-level detail for the line |
| V2            | Always present | Always present                                                 |
| V2 on iOS 26+ | Always present | N/A                                                            |

#### `text` trailing newline

V2 appends a trailing `\n` to `text`; V1 does not. Use `result.text.trimEnd().split('\n')` to split safely.

---

## OCR Engine Deep-Dive

### V1: Raw Platform Output

- **iOS**: One block per `VNRecognizedTextObservation`. Language correction is **enabled**, which helps with general prose but may merge or alter words in structured tables.
- **Android**: One block per ML Kit `TextLine`. The full `text` string is ML Kit's native concatenation of all recognized lines.

### V2: Adaptive LineCluster (iOS < 26 and Android)

The **LineCluster** algorithm operates at word level and reconstructs visual lines through four heuristics applied in order for each word element:

1. **Height Compatibility** — Elements whose height ratio (`minH / maxH`) falls below `0.40` are never grouped, so subscripts, headers and footnotes are not merged into adjacent lines.
2. **Vertical Overlap & Centerline** — An element must vertically overlap the cluster by ≥ 50% of the smaller height, or have its center within 70% of the typical line height from the cluster's **median center Y**.
3. **Adaptive Growth Constraint** — A merge is rejected if it would grow the cluster's bounding box beyond `1.2×` the typical line height (stacked) or `2.0×` (side by side).
4. **Best-Cluster Scoring** — When several clusters qualify, the highest vertical overlap wins; ties go to the closest centerline.

Words in each cluster are then sorted left-to-right, and proportional spaces are inserted for large gaps (`0.3×` space-width factor, capped at 10), recreating column alignment on receipts and tables.

### V2: iOS 26+ Native Path

On iOS 26 and later, `textVersion: 2` uses `RecognizeDocumentsRequest` — Apple's document understanding API — which returns native paragraphs, tables, lists, barcodes and data-detector matches. The `text` / `blocks` format is the same as the LineCluster path, so no code changes are required.

---

## Text Reconstruction

`reconstructText` re-renders `blocks` as a column-aligned plain-text string. It reads `result.metadata` and picks the right strategy itself:

| Engine                         | Strategy                                                  |
| ------------------------------ | --------------------------------------------------------- |
| V2 · ML Kit or VNRecognizeText | Returns `text` directly (column spacing already in place) |
| iOS 26+ RecognizeDocuments     | Spatially reconstructs from paragraph blocks              |
| V1 · either platform           | Spatially reconstructs from line blocks                   |

```typescript
import { reconstructText } from '@hoshomoh/react-native-document-scanner';

const [page] = await scanDocuments({ includeText: true });
if (page) console.log(reconstructText(page, { lineWidth: 48 }));
```

| Option              | Type     | Default    | Description                                                                  |
| ------------------- | -------- | ---------- | ---------------------------------------------------------------------------- |
| `lineWidth`         | `number` | `56`       | Output width in characters. 48 for narrow receipts, 64+ for wide documents.  |
| `minConfidence`     | `number` | none       | Drop blocks below this confidence before reconstruction (block-based paths). |
| `rowGroupingFactor` | `number` | per engine | Advanced: Y-proximity threshold as a multiple of the median line height.     |

---

## OCR Accuracy

- **Filters**: for phone-camera photos use `filter: Filter.OCR_OPTIMIZED` (denoise → sharpen → monochrome).
- **Languages (iOS)**: if you know the receipt's language, `recognitionLanguages: ['de-DE']` avoids misdetection; `customWords` helps with shop names when language correction is on.
- **Confidence**: `reconstructText(result, { minConfidence: 0.4 })` drops blocks the engine was unsure about.

| Scenario                             | Cause                                                  | Mitigation                                          |
| ------------------------------------ | ------------------------------------------------------ | --------------------------------------------------- |
| Unusual fonts / handwriting          | OCR engines are trained on standard print              | `ocrOptimized` filter; V2 for structured documents  |
| iOS 26+ item/price column mispairing | Paragraph Y centres may differ slightly across columns | Adjust `rowGroupingFactor` in `reconstructText`     |
| Non-Latin scripts on Android         | Only the Latin model is bundled                        | Latin-script languages only (EN, DE, FR, ES, TR, …) |
| Very small text dropped (iOS < 26)   | Below `minimumTextHeight` (1% of image height)         | Crop closer to the document                         |

---

## Technical Safeguards

- **Non-blocking**: image processing and OCR run on Swift Concurrency tasks or Kotlin coroutines; the UI thread is never blocked.
- **Bounded memory**: sources are validated up front but decoded one page at a time; PDF pages render lazily; photos above 24 MP and PDF pages above 16 MP are scaled down. On iOS the heavy work runs on one serial queue, outside Swift's cooperative thread pool.
- **Upright images**: EXIF orientation (all eight, including mirrored) is applied before filters and OCR on both platforms.
- **Errors are never hidden**: an OCR engine failure rejects with `OPERATION_FAILED` instead of returning empty text.
- **Coordinate parity**: Vision's bottom-left origin is converted to top-left (`y = 1 - originY - height`), so overlays work identically on both platforms.
- **Independent calls**: concurrent `processDocuments` calls each settle their own promise; a second `scanDocuments` while the scanner is open rejects with `OPERATION_FAILED`.

---

## Testing

- **Unit tests** (`yarn test`): text reconstruction and the receipt parser, including real device OCR output from iOS and Android.
- **On-device integration suite** (`example/src/integration`): runs against the real native module in a release build of the example app — OCR, EXIF rotation, PDFs, data URIs, file details, filters, error codes, concurrency and iOS 26 structure, with `parseReceipt` on Hermes. The Android build has no network permissions.

  ```sh
  scripts/integration/run-ios.sh "iPhone 16" iOS-18-4  # device type, runtime (fragment)
  scripts/integration/run-android.sh            # needs a running emulator
  scripts/integration/check-android-apk.sh      # permissions + 16 KB alignment
  ```

  Fixtures are generated by `scripts/integration/generate-fixtures.swift`. The camera UI itself (`scanDocuments`) cannot be automated and is tested by hand.

---

## Requirements

- React Native 0.84+ with the New Architecture (tested on 0.88)
- iOS 16.0+, built with Xcode 26 or newer (iOS 26 SDK; document structure needs iOS 26 at runtime)
- Android API 24+, `compileSdk` 36

## License

MIT
