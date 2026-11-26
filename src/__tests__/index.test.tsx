const mockScan = jest.fn((_options: unknown) => Promise.resolve([]));
const mockProcess = jest.fn((_options: unknown) => Promise.resolve([]));

jest.mock('../NativeDocumentScanner', () => {
  const actual = jest.requireActual('../NativeDocumentScanner');
  return {
    ...actual,
    __esModule: true,
    // Closures, because jest.mock is hoisted above the mock declarations.
    default: {
      scanDocuments: (o: unknown) => mockScan(o),
      processDocuments: (o: unknown) => mockProcess(o),
    },
  };
});

jest.mock('react-native', () => ({
  TurboModuleRegistry: { getEnforcing: jest.fn() },
}));

import {
  scanDocuments,
  processDocuments,
  isCancelError,
  isScannerError,
  ScannerErrorCode,
} from '../index';

beforeEach(() => {
  mockScan.mockClear();
  mockProcess.mockClear();
});

describe('bridge calls', () => {
  it('scanDocuments() sends an empty object, never undefined (iOS null-reference crash)', async () => {
    await scanDocuments();
    expect(mockScan).toHaveBeenCalledWith({});
  });

  it('scanDocuments(options) passes options through', async () => {
    await scanDocuments({ maxPageCount: 2 });
    expect(mockScan).toHaveBeenCalledWith({ maxPageCount: 2 });
  });

  it('processDocuments(undefined) sends an empty images array', async () => {
    await processDocuments(undefined as never);
    expect(mockProcess).toHaveBeenCalledWith({ images: [] });
  });
});

describe('error helpers', () => {
  const nativeError = (code: string) =>
    Object.assign(new Error('native'), { code });

  it('isCancelError recognises CANCELED only', () => {
    expect(isCancelError(nativeError('CANCELED'))).toBe(true);
    expect(isCancelError(nativeError('NOT_SUPPORTED'))).toBe(false);
    expect(isCancelError(new Error('plain'))).toBe(false);
    expect(isCancelError(undefined)).toBe(false);
    expect(isCancelError('CANCELED')).toBe(false);
  });

  it('isScannerError matches any known code, or a specific one', () => {
    expect(isScannerError(nativeError('INVALID_SOURCE'))).toBe(true);
    expect(
      isScannerError(
        nativeError('INVALID_SOURCE'),
        ScannerErrorCode.INVALID_SOURCE
      )
    ).toBe(true);
    expect(
      isScannerError(nativeError('INVALID_SOURCE'), ScannerErrorCode.CANCELED)
    ).toBe(false);
    expect(isScannerError(nativeError('E_SOMETHING_ELSE'))).toBe(false);
    // Plain objects are not errors, even with a known code.
    expect(isScannerError({ code: 'CANCELED' })).toBe(false);
  });
});
