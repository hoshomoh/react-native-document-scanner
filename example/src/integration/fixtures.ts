import { Image, Platform } from 'react-native';

/** Must match `applicationId` in example/android/app/build.gradle and ANDROID_PACKAGE in scripts/integration/common.sh. */
const ANDROID_PACKAGE = 'com.documentscannerexample';

/** `androidFolder` follows React Native's Android asset rule: images go to `drawable`, other types to `raw`. */
const FIXTURES = {
  receiptUs: {
    asset: require('./fixtures/receipt-en-us.jpg'),
    androidFolder: 'drawable',
  },
  receiptUsExifRotated: {
    asset: require('./fixtures/receipt-en-us-exif-rotated.jpg'),
    androidFolder: 'drawable',
  },
  receiptDe: {
    asset: require('./fixtures/receipt-de.png'),
    androidFolder: 'drawable',
  },
  receiptQr: {
    asset: require('./fixtures/receipt-qr.png'),
    androidFolder: 'drawable',
  },
  invoicePdf: {
    asset: require('./fixtures/invoice-2-pages.pdf'),
    androidFolder: 'raw',
  },
} as const;

export type FixtureName = keyof typeof FIXTURES;

/**
 * Debug builds serve assets from Metro over HTTP, which the library rejects.
 * Android release builds resolve to a bare resource name.
 */
export function fixtureUri(name: FixtureName): string {
  const { asset, androidFolder } = FIXTURES[name];
  const uri = Image.resolveAssetSource(asset)?.uri;
  if (!uri) {
    throw new Error(`Fixture ${name} could not be resolved`);
  }
  if (uri.startsWith('http')) {
    throw new Error(
      `Fixture ${name} resolved to ${uri}. Run the integration suite on a release build (assets must be bundled).`
    );
  }
  if (Platform.OS === 'android' && !uri.includes('://')) {
    return `android.resource://${ANDROID_PACKAGE}/${androidFolder}/${uri}`;
  }
  return uri;
}
