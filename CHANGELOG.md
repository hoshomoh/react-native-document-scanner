# Changelog

## [3.0.0](https://github.com/hoshomoh/react-native-document-scanner/compare/react-native-document-scanner@v2.0.0...react-native-document-scanner@v3.0.0) (2026-11-28)


### ⚠ BREAKING CHANGES

* on-device receipt reading, PDFs and iOS 26 document structure, RN 0.88 and Android 16 KB pages ([#7](https://github.com/hoshomoh/react-native-document-scanner/issues/7))

### Features

* on-device receipt reading, PDFs and iOS 26 document structure, RN 0.88 and Android 16 KB pages ([#7](https://github.com/hoshomoh/react-native-document-scanner/issues/7)) ([fd6b696](https://github.com/hoshomoh/react-native-document-scanner/commit/fd6b69658bc1f33ea902059d58a9a06b9048a7c5))

## [2.0.0](https://github.com/hoshomoh/react-native-document-scanner/compare/react-native-document-scanner@v1.2.1...react-native-document-scanner@v2.0.0) (2026-03-12)


### ⚠ BREAKING CHANGES

* `filter`, `format`, `platform`, and `ocrEngine` fields now use TypeScript enums (`FilterType`, `FormatType`, `Platform`, `OcrEngine`) instead of string literal unions. Update call sites to use enum values, e.g.

### Features

* replace string literal unions with enums for RN 0.84 codegen compatibility ([6ebd966](https://github.com/hoshomoh/react-native-document-scanner/commit/6ebd966e3848ef78c600dc9bfb80421f477a4fe5))

## [1.2.1](https://github.com/hoshomoh/react-native-document-scanner/compare/react-native-document-scanner@v1.2.0...react-native-document-scanner@v1.2.1) (2026-02-22)

### Bug Fixes

- fixed issue with NPM TOKEN causing push failure ([4aa1aca](https://github.com/hoshomoh/react-native-document-scanner/commit/4aa1aca2ef7142518f7d58d3bfc77259b75ef31d))

## [1.2.0](https://github.com/hoshomoh/react-native-document-scanner/compare/react-native-document-scanner@v1.1.0...react-native-document-scanner@v1.2.0) (2026-02-22)

### Features

- added support for RecognizeDocumentsRequest on IOS 26 ([4b7368f](https://github.com/hoshomoh/react-native-document-scanner/commit/4b7368ff3b94699779f40a04fbf0699ee12fedf7))

### Bug Fixes

- fixed issue with CI not auto releasing after release PR is merged ([7bfdf47](https://github.com/hoshomoh/react-native-document-scanner/commit/7bfdf47a2af1ca1a76b2dfc67cd7c1bc304d55c6))

## [1.1.0](https://github.com/hoshomoh/react-native-document-scanner/compare/react-native-document-scanner@v1.0.0...react-native-document-scanner@v1.1.0) (2026-01-05)

### Features

- added android implementation ([#1](https://github.com/hoshomoh/react-native-document-scanner/issues/1)) ([565ddc6](https://github.com/hoshomoh/react-native-document-scanner/commit/565ddc61fedeba296f1c04deda619692fbe9f11a))

## 1.0.0 (2026-01-05)

### Features

- added android implementation ([#1](https://github.com/hoshomoh/react-native-document-scanner/issues/1)) ([565ddc6](https://github.com/hoshomoh/react-native-document-scanner/commit/565ddc61fedeba296f1c04deda619692fbe9f11a))
