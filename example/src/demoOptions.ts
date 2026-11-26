import * as React from 'react';
import {
  Filter,
  Format,
  type FilterType,
  type FormatType,
  type ProcessOptions,
  type ScanOptions,
} from '@hoshomoh/react-native-document-scanner';

/** What the demo's settings screen edits. Numbers stay strings while typed. */
export interface DemoSettings {
  maxPageCount: string;
  quality: string;
  format: FormatType;
  filter: FilterType;
  includeBase64: boolean;
  includeText: boolean;
  textVersion: string;
}

export const DEFAULT_SETTINGS: DemoSettings = {
  maxPageCount: '5',
  quality: '0.8',
  format: Format.JPG,
  filter: Filter.COLOR,
  includeBase64: false,
  includeText: true,
  textVersion: '2',
};

/** Parses a typed number, falling back to the default when the field is empty or invalid. */
function numberOr(typed: string, fallback: string): number {
  const value = Number(typed);
  return typed.trim() !== '' && Number.isFinite(value)
    ? value
    : Number(fallback);
}

/** Options shared by scanning and processing, read from the settings screen. */
function sharedOptions(settings: DemoSettings) {
  return {
    quality: numberOr(settings.quality, DEFAULT_SETTINGS.quality),
    format: settings.format,
    filter: settings.filter,
    includeBase64: settings.includeBase64,
    includeText: settings.includeText,
    textVersion: numberOr(settings.textVersion, DEFAULT_SETTINGS.textVersion),
  };
}

export function buildScanOptions(settings: DemoSettings): ScanOptions {
  return {
    ...sharedOptions(settings),
    maxPageCount: numberOr(
      settings.maxPageCount,
      DEFAULT_SETTINGS.maxPageCount
    ),
  };
}

export function buildProcessOptions(
  settings: DemoSettings,
  images: string[]
): ProcessOptions {
  return { ...sharedOptions(settings), images };
}

/** Settings state plus a per-field setter, e.g. `set('quality')('0.9')`. */
export function useDemoSettings() {
  const [settings, setSettings] = React.useState(DEFAULT_SETTINGS);
  const set = React.useCallback(
    <K extends keyof DemoSettings>(key: K) =>
      (value: DemoSettings[K]) =>
        setSettings((current) => ({ ...current, [key]: value })),
    []
  );
  return { settings, set };
}
