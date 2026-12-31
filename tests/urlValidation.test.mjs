import assert from "node:assert/strict"
import { test } from "node:test"
import { getDestinationUrlError } from "../src/lib/urlValidation.ts"

test("accepts absolute HTTP and HTTPS destinations", () => {
  assert.equal(getDestinationUrlError("https://example.com/path?q=1"), undefined)
  assert.equal(getDestinationUrlError("http://localhost:3000/"), undefined)
})

test("rejects non-web URL protocols", () => {
  for (const value of [
    "ftp://example.com/file",
    "mailto:user@example.com",
    "javascript:alert(1)",
    "data:text/html,hello",
    "file:///etc/passwd",
  ]) {
    assert.equal(
      getDestinationUrlError(value),
      "Destination URL must start with http:// or https://",
      value,
    )
  }
})

test("rejects invalid and relative destinations", () => {
  for (const value of ["", "   ", "/relative/path", "example.com", "http://"]) {
    const message = getDestinationUrlError(value)
    assert.ok(message, JSON.stringify(value))
    assert.notEqual(message, undefined)
  }
})

test("trims surrounding whitespace before parsing", () => {
  assert.equal(getDestinationUrlError("  https://example.com/path  "), undefined)
})
