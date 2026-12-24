// No imports here: actions/auth and helpers/localization both need this rule.
// A code is two letters, optionally followed by a region (`en-GB`, `uk_UA`), which is dropped.
export default function readLanguageCode(value: unknown): string | null {
  if (typeof value !== 'string') return null;

  const match = /^([a-z]{2})(?:[-_](?:[a-z]{2}|\d{3}))?$/i.exec(value);

  return match ? match[1].toLowerCase() : null;
}
