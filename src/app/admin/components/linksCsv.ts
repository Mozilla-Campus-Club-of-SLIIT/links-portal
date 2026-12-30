interface LinkCsvRow {
  short_code: string
  original_url: string
  status: string
  clicks: number
  created_at: string
  expires_at: string | null
}

const CSV_HEADER = [
  "Short Code",
  "Short URL",
  "Original URL",
  "Status",
  "Clicks",
  "Created At",
  "Expires At",
]

function escapeCsvCell(value: string | number | null): string {
  let text = String(value ?? "")

  // Quoting alone does not stop spreadsheets from interpreting a cell as a formula.
  // Also guard leading tabs/newlines and formula markers after whitespace.
  if (typeof value === "string" && (/^[\t\r\n]/.test(text) || /^\s*[=+\-@＝＋－＠]/u.test(text))) {
    text = "'" + text
  }

  return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text
}

export function createLinksCsv(links: readonly LinkCsvRow[], origin: string): string {
  const rows = links.map((link) =>
    [
      link.short_code,
      origin + "/l/" + encodeURIComponent(link.short_code),
      link.original_url,
      link.status,
      link.clicks,
      link.created_at,
      link.expires_at,
    ]
      .map(escapeCsvCell)
      .join(","),
  )

  return [CSV_HEADER.join(","), ...rows].join("\r\n") + "\r\n"
}

export function downloadLinksCsv(csv: string, date = new Date()): void {
  // Use the administrator's local calendar date in the filename.
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  const anchor = document.createElement("a")
  // The UTF-8 BOM helps Excel recognize non-ASCII characters correctly.
  const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" })
  const objectUrl = URL.createObjectURL(blob)

  try {
    anchor.href = objectUrl
    anchor.download = "sliit-mozilla-links-" + year + "-" + month + "-" + day + ".csv"
    anchor.hidden = true
    document.body.appendChild(anchor)
    anchor.click()
  } finally {
    anchor.remove()
    // Give the browser time to start the download before releasing the URL.
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
  }
}
