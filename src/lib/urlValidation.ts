/**
 * Return a validation message when a destination is not an absolute HTTP(S) URL.
 * Short links only redirect to web destinations, so reject other URL schemes
 * before they can be persisted.
 */
export function getDestinationUrlError(value: string): string | undefined {
  const trimmed = value.trim()
  if (!trimmed) return "Enter a destination URL."

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return "Enter a valid URL, e.g. https://example.com"
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return "Destination URL must start with http:// or https://"
  }

  return undefined
}
