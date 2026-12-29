// Run with Node.js 22.18+ using: node --test tests/linksCsv.test.mjs
import assert from "node:assert/strict"
import { test } from "node:test"
import { createLinksCsv, downloadLinksCsv } from "../src/app/admin/components/linksCsv.ts"

const header = "Short Code,Short URL,Original URL,Status,Clicks,Created At,Expires At"
const origin = "https://links.example.org"
const link = {
  short_code: "event",
  original_url: "https://example.org/event",
  status: "Active",
  clicks: 1234,
  created_at: "2026-12-01T10:00:00Z",
  expires_at: null,
}

test("exports all seven columns in order, preserving raw counts and dates", () => {
  const csv = createLinksCsv([
    link,
    { ...link, short_code: "past event", status: "Expired", expires_at: "2026-12-10T00:00:00Z" },
    { ...link, short_code: "inactive", status: "Inactive", clicks: 0 },
  ], origin)

  assert.equal(csv, [
    header,
    "event,https://links.example.org/l/event,https://example.org/event,Active,1234,2026-12-01T10:00:00Z,",
    "past event,https://links.example.org/l/past%20event,https://example.org/event,Expired,1234,2026-12-01T10:00:00Z,2026-12-10T00:00:00Z",
    "inactive,https://links.example.org/l/inactive,https://example.org/event,Inactive,0,2026-12-01T10:00:00Z,",
    "",
  ].join("\r\n"))
})

test("escapes commas, quotes and embedded newlines", () => {
  const csv = createLinksCsv([{ ...link, original_url: 'https://example.org/a,b?x="a"\nnext' }], origin)
  assert.ok(csv.includes('"https://example.org/a,b?x=""a""\nnext"'))
})

test("neutralizes formula prefixes, including leading whitespace and control characters", () => {
  for (const code of ["=1+1", "+1", "-1", "@SUM(A1)", "  =1", "\t=1", "\r=1", "\n=1", "＝1"]) {
    const csv = createLinksCsv([{ ...link, short_code: code }], origin)
    const cell = "'" + code
    const escaped = /[",\r\n]/.test(cell) ? '"' + cell.replace(/"/g, '""') + '"' : cell
    assert.ok(csv.startsWith(header + "\r\n" + escaped + ","), "unsafe cell: " + JSON.stringify(code))
  }
})

test("exports every supplied row, even more than one page", () => {
  const rows = Array.from({ length: 25 }, (_, index) => ({ ...link, short_code: "link-" + index }))
  const csv = createLinksCsv(rows, origin)
  assert.equal(csv.trimEnd().split("\r\n").length, 26)
  assert.ok(csv.includes("/l/link-24"))
})

test("returns only the header for an empty list", () => {
  assert.equal(createLinksCsv([], origin), header + "\r\n")
})

test("creates a UTF-8 download, removes the temporary anchor and revokes the URL", async (t) => {
  let blob
  let clicked = false
  let removed = false
  let appended = false
  let release
  const anchor = {
    click() {
      assert.equal(appended, true)
      clicked = true
    },
    remove() { removed = true },
  }
  const oldDocument = globalThis.document
  const oldWindow = globalThis.window
  t.after(() => {
    if (oldDocument === undefined) delete globalThis.document
    else globalThis.document = oldDocument
    if (oldWindow === undefined) delete globalThis.window
    else globalThis.window = oldWindow
  })
  globalThis.document = {
    createElement(tag) {
      assert.equal(tag, "a")
      return anchor
    },
    body: { appendChild(element) { assert.equal(element, anchor); appended = true } },
  }
  globalThis.window = { setTimeout(callback) { release = callback } }
  t.mock.method(URL, "createObjectURL", (value) => { blob = value; return "blob:test" })
  const revoke = t.mock.method(URL, "revokeObjectURL", () => {})

  const csv = createLinksCsv([{ ...link, short_code: "zażółć" }], origin)
  downloadLinksCsv(csv, new Date(2026, 11, 9))

  assert.equal(anchor.download, "sliit-mozilla-links-2026-12-09.csv")
  assert.equal(anchor.href, "blob:test")
  assert.equal(clicked, true)
  assert.equal(removed, true)
  assert.equal(blob.type, "text/csv;charset=utf-8")
  const bytes = new Uint8Array(await blob.arrayBuffer())
  assert.deepEqual([...bytes.slice(0, 3)], [239, 187, 191])
  assert.equal(new TextDecoder().decode(bytes), csv)
  assert.equal(revoke.mock.callCount(), 0)
  release()
  assert.equal(revoke.mock.callCount(), 1)
  assert.deepEqual(revoke.mock.calls[0].arguments, ["blob:test"])
})
