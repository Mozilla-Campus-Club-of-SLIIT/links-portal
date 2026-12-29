"use client"

import { useEffect, useCallback, useState, useMemo, useRef,  type FormEvent } from "react"
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome"
import {
  faCheck,
  faCopy,
  faFileCsv,
  faPlus,
  faQrcode,
  faSpinner,
  faTriangleExclamation,
  faXmark,
  faMagnifyingGlass,
  faTrash,
  faRotateRight,
  faPenToSquare,
} from "@fortawesome/free-solid-svg-icons"
import { supabase } from "@/lib/supabase"
import QRCodeDisplay from "@/app/components/QRCodeDisplay"
import GenerateLinkForm from "@/app/components/GenerateLinkForm"
import { createLinksCsv, downloadLinksCsv } from "./linksCsv"

interface LinkRecord {
  original_url: string
  short_code: string
  expires_at: string | null
  is_active: boolean
  created_at: string
  clicks: number
}

// Pagination: number of links shown per page
const ITEMS_PER_PAGE = 10
const EXPIRATION_REFRESH_INTERVAL_MS = 15_000

// Pagination: shared style for the Previous / Next buttons
const paginationButtonClass =
  "rounded-md border-2 border-black bg-white px-3 py-1 text-sm font-bold text-black shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] hover:bg-orange-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-white"

function formatExpiration(expiresAt: string | null) {
  if (!expiresAt) return "Never"

  const date = new Intl.DateTimeFormat("en", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(new Date(expiresAt));

  const time = new Intl.DateTimeFormat("en", {
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(expiresAt));

  return `${date}\n${time}`;

  // Format is (date is in first line and time second line)
  // Dec 9, 2026
  //  9:13 PM
}

const clickCountFormatter = new Intl.NumberFormat("en")

function formatClicks(clicks: number) {
  return clickCountFormatter.format(clicks)
}

// check link expire is not null and newly added date is less than or equal to today
function isLinkExpired(link: LinkRecord, now: number): boolean {
  return link.expires_at !== null && new Date(link.expires_at).getTime() <= now
}

function toDateTimeLocalValue(iso: string | null): string {
  if (!iso) return ""
  const date = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

// <input type="datetime-local"> value (local time, no timezone) → UTC ISO string for the database.
// JavaScript reads a date string without a timezone as LOCAL time, so toISOString() converts correctly.
function fromDateTimeLocalValue(value: string): string {
  return new Date(value).toISOString()
}

// Values typed into the edit form
interface EditFormValues {
  url: string
  hasExpiration: boolean
  expiresAt: string // datetime-local format
}

// One optional message per field; an empty object means the form is valid
interface EditFormErrors {
  url?: string
  expiresAt?: string
}

// The destination must be a valid http:// or https:// URL (same rule as the /l/[slug] redirect)
function getUrlError(url: string): string | undefined {
  const trimmed = url.trim()
  if (!trimmed) return "Enter a destination URL."

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return "Enter a valid URL, e.g. https://example.com"
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return "The URL must start with http:// or https://"
  }
  return undefined
}

// When expiration is enabled, a date is required and must be in the future
function getExpirationError(hasExpiration: boolean, expiresAt: string, now: number) {
  if (!hasExpiration) return undefined
  if (!expiresAt) return "Choose an expiration date, or turn expiration off."

  const time = new Date(expiresAt).getTime()
  if (Number.isNaN(time)) return "Enter a valid date and time."
  if (time <= now) return "The expiration date must be in the future."
  return undefined
}

// Validates the whole edit form; returns {} when everything is valid
function validateEditForm(values: EditFormValues, now: number): EditFormErrors {
  const errors: EditFormErrors = {}

  const urlError = getUrlError(values.url)
  if (urlError) errors.url = urlError

  const expiresAtError = getExpirationError(values.hasExpiration, values.expiresAt, now)
  if (expiresAtError) errors.expiresAt = expiresAtError

  return errors
}

// The fields sent to Supabase when saving an edit
interface LinkChanges {
  original_url: string
  expires_at: string | null
  is_active: boolean
}

type StatusFilter = "all" | "active" | "inactive" | "expired"

// Dropdown options: `value` is used in code, `label` is shown to the user
const STATUS_FILTERS: { value: StatusFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "active", label: "Active Only" },
  { value: "inactive", label: "Inactive Only" },
  { value: "expired", label: "Expired" },
]

// Does the link match the selected status?
function matchesStatus(link: LinkRecord, status: StatusFilter, now: number): boolean {
  if (status === "all") return true

  const isExpired = isLinkExpired(link, now)
  if (status === "expired") return isExpired
  if (isExpired) return false

  return status === "active" ? link.is_active : !link.is_active
}

// Does the link match the (already trimmed + lowercased) search text?
function matchesSearch(link: LinkRecord, needle: string): boolean {
  if (!needle) return true
  return (
    link.original_url.toLowerCase().includes(needle) ||
    link.short_code.toLowerCase().includes(needle)
  )
}

// Keep links that match BOTH the status filter and the search text (case-insensitive).
function filterLinks(
  links: LinkRecord[],
  query: string,
  status: StatusFilter,
  now: number,
): LinkRecord[] {
  const needle = query.trim().toLowerCase()
  if (!needle && status === "all") return links

  return links.filter((link) => matchesStatus(link, status, now) && matchesSearch(link, needle))
}

function getStatusDisplay(isExpired: boolean, isActive: boolean) {
  if (isExpired) {
    return {
      label: "Expired",
      buttonClass: "bg-red-200 text-red-900",
      toggleAction: null,
    }
  }

  if (isActive) {
    return {
      label: "Active",
      buttonClass: "bg-green-200 text-black hover:bg-green-300",
      toggleAction: "Deactivate",
    }
  }

  return {
    label: "Inactive",
    buttonClass: "bg-gray-200 text-gray-700 hover:bg-gray-300",
    toggleAction: "Activate",
  }
}

// Picks the message to show instead of table rows, or null when there are rows to show.
// Replaces the nested ternary in <tbody> so the component stays simple.
function getTableMessage(
  isLoading: boolean,
  hasError: boolean,
  totalLinks: number,
  matchingLinks: number,
): string | null {
  if (isLoading) return "Loading links..."
  if (hasError) return "Links are unavailable right now."
  if (totalLinks === 0)
    return 'No links created yet. Click "Create Link" above to generate your first link!'
  if (matchingLinks === 0) return "No links found matching your search."
  return null
}

// A single full-width row for the loading, error and empty states.
function TableMessageRow({
  message,
  isLoading,
}: Readonly<{ message: string; isLoading: boolean }>) {
  return (
    <tr>
      <td colSpan={6} className="px-3 py-10 text-center text-sm font-medium text-gray-600">
        {isLoading ? (
          <output className="inline-flex items-center gap-2">
            <FontAwesomeIcon aria-hidden="true" icon={faSpinner} className="animate-spin" />
            {message}
          </output>
        ) : (
          message
        )}
      </td>
    </tr>
  )
}

// confirmation dialog shown before a link is deleted
function DeleteConfirmDialog({
  link,
  isDeleting,
  onCancel,
  onConfirm,
}: Readonly<{
  link: LinkRecord
  isDeleting: boolean
  onCancel: () => void
  onConfirm: () => void
}>) {
  // Close with the Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel()
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [onCancel])

  return (
    <dialog
      open
      aria-labelledby="delete-modal-title"
      aria-describedby="delete-modal-description"
      className="fixed inset-0 z-50 m-0 flex h-full w-full max-h-none max-w-none items-center justify-center border-0 bg-transparent p-4 animate-in fade-in duration-200"
    >
      {/* Backdrop: clicking outside cancels */}
      <button
        type="button"
        aria-label="Cancel delete"
        tabIndex={-1}
        className="fixed inset-0 bg-black/60 backdrop-blur-sm border-0 cursor-default"
        onClick={onCancel}
      />
      <div className="relative z-10 w-full max-w-sm rounded-3xl border-2 border-black bg-white p-6 shadow-[6px_6px_0px_0px_rgba(0,0,0,1)]">
        <div className="mb-4 flex items-center gap-2 border-b-2 border-black/10 pb-3">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg border-2 border-black bg-red-100 text-red-700">
            <FontAwesomeIcon aria-hidden="true" icon={faTrash} />
          </span>
          <h3 id="delete-modal-title" className="text-lg font-extrabold text-black">
            Delete link?
          </h3>
        </div>

        <div id="delete-modal-description" className="mb-6 text-sm font-medium text-gray-700">
          <p className="mb-3">This will permanently delete the short link:</p>
          <p className="mb-2 inline-block rounded-md border-2 border-black bg-orange-100 px-2 py-1 font-mono text-sm font-bold text-black break-all">
            {link.short_code}
          </p>
          <p className="truncate text-xs text-gray-500" title={link.original_url}>
            {link.original_url}
          </p>
          <p className="mt-3 font-bold text-red-700">This action cannot be undone.</p>
        </div>

        <div className="flex justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={isDeleting}
            autoFocus
            className="rounded-xl border-2 border-black bg-white px-4 py-2 text-sm font-extrabold text-black shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] hover:bg-orange-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isDeleting}
            className="inline-flex items-center gap-2 rounded-xl border-2 border-black bg-red-600 px-4 py-2 text-sm font-extrabold text-white shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] hover:bg-red-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 cursor-pointer disabled:cursor-wait disabled:opacity-70"
          >
            {isDeleting && (
              <FontAwesomeIcon aria-hidden="true" icon={faSpinner} className="animate-spin" />
            )}
            {isDeleting ? "Deleting..." : "Delete"}
          </button>
        </div>
      </div>
    </dialog>
  )
}

// Shared style for the edit form's text and date inputs
const editInputClass =
  "w-full rounded-xl border-2 border-black bg-white px-3 py-2 text-sm font-medium text-black shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600 disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-gray-500 aria-[invalid=true]:border-red-600"

// Accessible Neo-Brutalist dialog for editing a link's URL, expiration and active state.
// The form values live here (not in LinksTable) because they are temporary until Save is pressed.
function EditLinkDialog({
  link,
  isSaving,
  saveError,
  onCancel,
  onSave,
}: Readonly<{
  link: LinkRecord
  isSaving: boolean
  saveError: string | null
  onCancel: () => void
  onSave: (changes: LinkChanges) => void
}>) {
  // Pre-filled from the selected link
  const [url, setUrl] = useState(link.original_url)
  const [isActive, setIsActive] = useState(link.is_active)
  const [hasExpiration, setHasExpiration] = useState(link.expires_at !== null)
  const [expiresAt, setExpiresAt] = useState(toDateTimeLocalValue(link.expires_at))
  const [errors, setErrors] = useState<EditFormErrors>({})

  // Close with the Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel()
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [onCancel])

  // Validate first; only call onSave when the form is valid
  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault() // stop the browser from reloading the page
    const formErrors = validateEditForm({ url, hasExpiration, expiresAt }, Date.now())
    setErrors(formErrors)
    if (Object.keys(formErrors).length > 0) return

    onSave({
      original_url: url.trim(),
      expires_at: hasExpiration ? fromDateTimeLocalValue(expiresAt) : null,
      is_active: isActive,
    })
  }

  return (
    <dialog
      open
      aria-labelledby="edit-modal-title"
      className="fixed inset-0 z-50 m-0 flex h-full w-full max-h-none max-w-none items-center justify-center border-0 bg-transparent p-4 animate-in fade-in duration-200"
    >
      {/* Backdrop: clicking outside cancels */}
      <button
        type="button"
        aria-label="Cancel editing"
        tabIndex={-1}
        className="fixed inset-0 bg-black/60 backdrop-blur-sm border-0 cursor-default"
        onClick={onCancel}
      />
      <div className="relative z-10 w-full max-w-md rounded-3xl border-2 border-black bg-white p-6 shadow-[6px_6px_0px_0px_rgba(0,0,0,1)]">
        <div className="mb-4 flex items-center gap-2 border-b-2 border-black/10 pb-3">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg border-2 border-black bg-orange-100 text-black">
            <FontAwesomeIcon aria-hidden="true" icon={faPenToSquare} />
          </span>
          <h3 id="edit-modal-title" className="text-lg font-extrabold text-black">
            Edit <span className="font-mono">/l/{link.short_code}</span>
          </h3>
        </div>

        {/* noValidate: we show our own error messages instead of the browser's */}
        <form onSubmit={handleSubmit} noValidate>
          {/* A disabled fieldset disables every input inside it while saving */}
          <fieldset disabled={isSaving} className="space-y-5">
            {/* Destination URL */}
            <div>
              <label htmlFor="edit-url" className="mb-1 block text-sm font-bold text-black">
                Destination URL
              </label>
              <input
                id="edit-url"
                type="url"
                value={url}
                onChange={(e) => {
                  setUrl(e.target.value)
                  setErrors((prev) => ({ ...prev, url: undefined }))
                }}
                autoFocus
                autoComplete="off"
                aria-invalid={errors.url ? true : undefined}
                aria-describedby={errors.url ? "edit-url-error" : undefined}
                className={editInputClass}
              />
              {errors.url && (
                <p id="edit-url-error" className="mt-1 text-sm font-semibold text-red-700">
                  {errors.url}
                </p>
              )}
            </div>

            {/* Expiration toggle + date */}
            <div>
              <label className="mb-2 flex cursor-pointer items-center gap-2 text-sm font-bold text-black">
                <input
                  type="checkbox"
                  checked={hasExpiration}
                  onChange={(e) => {
                    setHasExpiration(e.target.checked)
                    setErrors((prev) => ({ ...prev, expiresAt: undefined }))
                  }}
                  className="h-4 w-4 cursor-pointer accent-orange-600"
                />
                Set an expiration date
              </label>
              <label htmlFor="edit-expires-at" className="sr-only">
                Expiration date and time
              </label>
              <input
                id="edit-expires-at"
                type="datetime-local"
                value={expiresAt}
                min={toDateTimeLocalValue(new Date().toISOString())}
                onChange={(e) => {
                  setExpiresAt(e.target.value)
                  setErrors((prev) => ({ ...prev, expiresAt: undefined }))
                }}
                disabled={!hasExpiration}
                aria-invalid={errors.expiresAt ? true : undefined}
                aria-describedby={errors.expiresAt ? "edit-expires-at-error" : undefined}
                className={editInputClass}
              />
              {errors.expiresAt && (
                <p id="edit-expires-at-error" className="mt-1 text-sm font-semibold text-red-700">
                  {errors.expiresAt}
                </p>
              )}
              {!hasExpiration && (
                <p className="mt-1 text-xs text-gray-500">This link will never expire.</p>
              )}
            </div>

            {/* Active state */}
            <label className="flex cursor-pointer items-center gap-2 text-sm font-bold text-black">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="h-4 w-4 cursor-pointer accent-orange-600"
              />
              Active (visitors are redirected)
            </label>
          </fieldset>

          {/* Error from Supabase: the dialog stays open so the admin keeps their edits */}
          {saveError && (
            <p
              role="alert"
              className="mt-5 rounded-xl border-2 border-red-700 bg-red-50 px-3 py-2 text-sm font-semibold text-red-800"
            >
              {saveError}
            </p>
          )}

          <div className="mt-6 flex justify-end gap-3">
            <button
              type="button"
              onClick={onCancel}
              disabled={isSaving}
              className="rounded-xl border-2 border-black bg-white px-4 py-2 text-sm font-extrabold text-black shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] hover:bg-orange-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="inline-flex items-center gap-2 rounded-xl border-2 border-black bg-orange-500 px-4 py-2 text-sm font-extrabold text-white shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] hover:bg-orange-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black cursor-pointer disabled:cursor-wait disabled:opacity-70"
            >
              {isSaving && (
                <FontAwesomeIcon aria-hidden="true" icon={faSpinner} className="animate-spin" />
              )}
              {isSaving ? "Saving..." : "Save changes"}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  )
}

export default function LinksTable() {
  const [now, setNow] = useState(() => Date.now())
  const [links, setLinks] = useState<LinkRecord[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [copiedCode, setCopiedCode] = useState<string | null>(null)
  const [updatingCode, setUpdatingCode] = useState<string | null>(null)
  const [updateError, setUpdateError] = useState<string | null>(null)
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false)
  const [selectedQrLink, setSelectedQrLink] = useState<LinkRecord | null>(null)
  const [successNotification, setSuccessNotification] = useState<string | null>(null)
  const isMountedRef = useRef(true)
  const [isRefreshing, setIsRefreshing] = useState(false)

  // Short code of the link currently being deleted; null when no delete is in progress
  const [deletingCode, setDeletingCode] = useState<string | null>(null)

  // Link waiting for delete confirmation; null when the dialog is closed
  const [linkToDelete, setLinkToDelete] = useState<LinkRecord | null>(null)

  // Short code of the link whose changes are being saved; null when no save is in progress
  const [editingCode, setEditingCode] = useState<string | null>(null)

  // Link being edited; null when the edit dialog is closed
  const [linkToEdit, setLinkToEdit] = useState<LinkRecord | null>(null)

  // Error from the last failed save, shown inside the edit dialog
  const [editError, setEditError] = useState<string | null>(null)

  // Search text typed by the user
  const [search, setSearch] = useState("")

  // Selected status filter; "All" by default
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all")

  // Links matching the search AND the status filter, recalculated only when one of them changes
  const filteredLinks = useMemo(
    () => filterLinks(links, search, statusFilter, now),
    [links, search, statusFilter, now],
  )

  // Pagination: state and derived values (start)
  const [currentPage, setCurrentPage] = useState(1)

  // At least 1 page, so an empty table never shows "Page 1 of 0"
  const totalPages = Math.max(1, Math.ceil(filteredLinks.length / ITEMS_PER_PAGE))

  // Keep the page in range if the list shrinks
  const page = Math.min(currentPage, totalPages)

  const startIndex = (page - 1) * ITEMS_PER_PAGE
  const endIndex = startIndex + ITEMS_PER_PAGE

  // Links shown on the current page
  const paginatedLinks = useMemo(
    () => filteredLinks.slice(startIndex, endIndex),
    [filteredLinks, startIndex, endIndex],
  )

  // Message shown instead of rows (loading, error, no links, no matches), or null
  const tableMessage = getTableMessage(
    isLoading,
    errorMessage !== null,
    links.length,
    filteredLinks.length,
  )

  const canExport = !isLoading && !isRefreshing && errorMessage === null && filteredLinks.length > 0

  // Only show the pagination bar when there are links to page through
  const showPagination = tableMessage === null

  const handlePrevious = () => {
    setCurrentPage(Math.max(page - 1, 1))
  }

  const handleNext = () => {
    setCurrentPage(Math.min(page + 1, totalPages))
  }

  // Pagination: state and derived values (end)

  // Update the search text; a new search always starts from the first page
  const handleSearchChange = (value: string) => {
    setSearch(value)
    setCurrentPage(1)
  }

  // Change the status filter; a new filter always starts from the first page
  const handleStatusChange = (value: StatusFilter) => {
    setStatusFilter(value)
    setCurrentPage(1)
  }

  useEffect(() => {
    const intervalId = window.setInterval(() => setNow(Date.now()), EXPIRATION_REFRESH_INTERVAL_MS)

    return () => window.clearInterval(intervalId)
  }, [])


  const fetchLinks = useCallback(async () => {

      setErrorMessage(null)
      setIsRefreshing(true)


      try {
        const { data, error } = await supabase
          .from("links")
          .select("original_url, short_code, expires_at, is_active, created_at, clicks")
          .order("created_at", { ascending: false })
          .returns<LinkRecord[]>()

        if (error) throw error
        if (isMountedRef.current) setLinks(data ?? [])
      } catch (error) {
        console.error("Failed to fetch links:", error)
        if (isMountedRef.current) {
          setErrorMessage(error instanceof Error ? error.message : "An unexpected error occurred.")
        }
      } finally {
        if (isMountedRef.current){
          setIsLoading(false)
          setIsRefreshing(false)
        }
      }
  }, [])

  useEffect(() => {
     isMountedRef.current = true


    void fetchLinks()
    return () => {
      isMountedRef.current = false
    }
  }, [])


  useEffect(() => {                  
  
    function handleVisibilityChange() {
      if (document.visibilityState === "visible") {
          void fetchLinks()
      }
    }

      document.addEventListener("visibilitychange", handleVisibilityChange)
      return () => {
        document.removeEventListener("visibilitychange", handleVisibilityChange)

      }
  }, [fetchLinks])

  // Handle ESC key dismiss for QR modal
  useEffect(() => {
    if (!selectedQrLink) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelectedQrLink(null)
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [selectedQrLink])

  async function copyShortLink(shortCode: string) {
    try {
      await navigator.clipboard.writeText(
        `${window.location.origin}/l/${encodeURIComponent(shortCode)}`,
      )
      setCopiedCode(shortCode)
      window.setTimeout(() => setCopiedCode(null), 2000)
    } catch (error) {
      console.error("Failed to copy short link:", error)
    }
  }

  function handleExportCsv() {
    if (!canExport) return

    // Export every matching link, not just the current page; reuse the table's status logic.
    const csvRows = filteredLinks.map((link) => ({
      ...link,
      status: getStatusDisplay(isLinkExpired(link, now), link.is_active).label,
    }))

    try {
      downloadLinksCsv(createLinksCsv(csvRows, window.location.origin))
    } catch (error) {
      console.error("Failed to export links:", error)
      setUpdateError("Could not export links. Please try again.")
    }
  }

  async function toggleLinkStatus(link: LinkRecord) {
    if (updatingCode || isLinkExpired(link, now)) return

    const newStatus = !link.is_active
    setUpdatingCode(link.short_code)
    setUpdateError(null)

    setLinks((currentLinks) =>
      currentLinks.map((item) =>
        item.short_code === link.short_code ? { ...item, is_active: newStatus } : item,
      ),
    )

    try {
      const { error } = await supabase
        .from("links")
        .update({ is_active: newStatus })
        .eq("short_code", link.short_code)

      if (error) throw error
    } catch (error) {
      console.error("Failed to update link status:", error)

      setLinks((currentLinks) =>
        currentLinks.map((item) =>
          item.short_code === link.short_code ? { ...item, is_active: link.is_active } : item,
        ),
      )
      setUpdateError("Could not update the link status. Please try again.")
    } finally {
      setUpdatingCode(null)
    }
  }

  async function deleteLink(link: LinkRecord) {
    if (deletingCode) return // another delete is still running

    setDeletingCode(link.short_code) // disables the delete buttons while the request runs
    setUpdateError(null)

    try {
      // .select() makes Supabase return the deleted rows,
      // so we can tell whether anything was actually deleted
      const { data, error } = await supabase
        .from("links")
        .delete()
        .eq("short_code", link.short_code)
        .select("short_code")

      if (error) throw error
      // RLS blocks deletes silently (0 rows, no error), so check the result
      if (!data || data.length === 0) {
        throw new Error("No link was deleted. Check the delete permissions.")
      }

      setLinks((currentLinks) => currentLinks.filter((item) => item.short_code !== link.short_code))
      setSuccessNotification(`Short link "${link.short_code}" deleted.`)
      setTimeout(() => setSuccessNotification(null), 4000)
    } catch (error) {
      console.error("Failed to delete link:", error)
      setUpdateError("Could not delete the link. Please try again.")
    } finally {
      setDeletingCode(null) // always re-enable the buttons, success or failure
    }
  }

  const handleConfirmDelete = async () => {
    if (!linkToDelete) return // safety check, should never happen
    await deleteLink(linkToDelete) // the dialog shows "Deleting..." while this runs
    setLinkToDelete(null) // close the dialog (on success or failure)
  }

  // Closing the dialog is blocked while the delete request is running
  const handleCancelDelete = () => {
    if (deletingCode) return
    setLinkToDelete(null)
  }

  // Save a link's changes in Supabase. Returns true on success, so the dialog knows whether to close.
  async function updateLink(link: LinkRecord, changes: LinkChanges): Promise<boolean> {
    if (editingCode) return false // another save is still running

    setEditingCode(link.short_code)
    setEditError(null)

    try {
      const { data, error } = await supabase
        .from("links")
        .update(changes)
        .eq("short_code", link.short_code)
        .select("short_code")

      if (error) throw error

      if (!data || data.length === 0) {
        throw new Error("No link was updated. Check the update permissions.")
      }

      setLinks((currentLinks) =>
        currentLinks.map((item) =>
          item.short_code === link.short_code ? { ...item, ...changes } : item,
        ),
      )
      setSuccessNotification(`Short link "${link.short_code}" updated.`)
      setTimeout(() => setSuccessNotification(null), 4000)
      return true
    } catch (error) {
      console.error("Failed to update link:", error)
      setEditError("Could not save the changes. Please try again.")
      return false
    } finally {
      setEditingCode(null) // always re-enable the buttons, success or failure
    }
  }

  // Open the edit dialog for a link
  const handleOpenEdit = (link: LinkRecord) => {
    setEditError(null)
    setLinkToEdit(link)
  }

  // Called by the dialog's Save button with already-validated values.
  // Closes the dialog only on success; on failure it stays open so the admin keeps their edits.
  const handleSaveEdit = async (changes: LinkChanges) => {
    if (!linkToEdit) return // safety check, should never happen
    const saved = await updateLink(linkToEdit, changes)
    if (saved) setLinkToEdit(null)
  }

  // Closing the dialog is blocked while the save request is running
  const handleCancelEdit = () => {
    if (editingCode) return
    setLinkToEdit(null)
  }

  return (
    <section aria-labelledby="links-table-heading" className="mx-auto w-full max-w-5xl">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="mb-1 text-sm font-bold uppercase tracking-[0.16em] text-orange-600">
            Link library
          </p>
          <h2 id="links-table-heading" className="text-2xl font-extrabold text-black sm:text-3xl">
            Generated links
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <p className="font-mono text-sm font-bold text-gray-600">
            {isLoading ? "Loading links..." : `${links.length} links`}
          </p>



          <button     
            type="button"
            onClick={() => void fetchLinks()}
            disabled={isRefreshing}
            aria-label="Refresh links"
            title="Refresh links"
            className="inline-flex items-center gap-2 rounded-xl border-2 border-black bg-white px-3 py-2 text-sm font-extrabold text-black shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] hover:-translate-y-0.5 hover:-translate-x-0.5 active:translate-y-0.5 active:translate-x-0.5 transition-all hover:bg-gray-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 self-stretch justify-center"
          >
            <FontAwesomeIcon icon={faRotateRight} spin={isRefreshing} className="text-xs" />
          </button>



          <button
            type="button"
            onClick={handleExportCsv}
            disabled={!canExport}
            className="inline-flex items-center gap-2 rounded-xl border-2 border-black bg-white px-3 py-2 text-sm font-extrabold text-black shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] hover:bg-orange-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-white"
          >
            <FontAwesomeIcon aria-hidden="true" icon={faFileCsv} className="text-xs" />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            onClick={() => setIsCreateModalOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl border-2 border-black bg-orange-500 px-4 py-2 text-sm font-extrabold text-white shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] hover:-translate-y-0.5 hover:-translate-x-0.5 active:translate-y-0.5 active:translate-x-0.5 transition-all hover:bg-orange-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black cursor-pointer"
          >
            <FontAwesomeIcon icon={faPlus} className="text-xs" />
            <span>Create Link</span>
          </button>
        </div>
      </div>

      {successNotification && (
        <output className="block mb-5">
          <div className="flex items-center justify-between rounded-xl border-2 border-black bg-green-100 px-4 py-3 text-sm font-bold text-green-900 shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] animate-in fade-in duration-200">
            <div className="flex items-center gap-2">
              <FontAwesomeIcon icon={faCheck} className="text-green-700" />
              <span>{successNotification}</span>
            </div>
            <button
              type="button"
              onClick={() => setSuccessNotification(null)}
              aria-label="Dismiss notification"
              className="text-green-800 hover:text-black cursor-pointer"
            >
              <FontAwesomeIcon icon={faXmark} />
            </button>
          </div>
        </output>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="mb-5 flex items-start gap-3 rounded-xl border-2 border-red-700 bg-red-50 px-4 py-3 text-sm font-semibold text-red-800"
        >
          <FontAwesomeIcon aria-hidden="true" icon={faTriangleExclamation} className="mt-0.5" />
          <span>Unable to load links. {errorMessage}</span>
        </div>
      )}

      {updateError && (
        <div
          role="alert"
          className="mb-5 rounded-xl border-2 border-red-700 bg-red-50 px-4 py-3 text-sm font-semibold text-red-800"
        >
          <FontAwesomeIcon aria-hidden="true" icon={faTriangleExclamation} className="mr-2" />
          {updateError}
        </div>
      )}

      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-sm">
          <label htmlFor="links-search" className="sr-only">
            Search links by original URL or short code
          </label>
          <FontAwesomeIcon
            aria-hidden="true"
            icon={faMagnifyingGlass}
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-500"
          />
          <input
            id="links-search"
            type="search"
            value={search}
            onChange={(e) => handleSearchChange(e.target.value)}
            placeholder="Search by URL or short code"
            autoComplete="off"
            className="w-full rounded-xl border-2 border-black bg-white py-2 pl-9 pr-3 text-sm font-medium text-black shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] placeholder:text-gray-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600"
          />
        </div>

        {/* status filter dropdown */}
        <div className="flex items-center gap-2">
          <label htmlFor="links-status-filter" className="text-sm font-bold text-black">
            Status
          </label>
          <select
            id="links-status-filter"
            value={statusFilter}
            onChange={(e) => handleStatusChange(e.target.value as StatusFilter)}
            className="rounded-xl border-2 border-black bg-white px-3 py-2 text-sm font-bold text-black shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600"
          >
            {STATUS_FILTERS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="relative isolate">
        <div
          aria-hidden="true"
          className="absolute inset-0 translate-x-3 translate-y-3 rounded-2xl bg-orange-500"
        />
        <div className="relative overflow-hidden rounded-2xl border-2 border-black bg-white">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-left">
              <thead className="bg-orange-100">
                <tr className="border-b-2 border-black">
                  <th
                    scope="col"
                    className="px-3 py-4 text-xs font-extrabold uppercase tracking-wider text-black"
                  >
                    Original URL
                  </th>
                  <th
                    scope="col"
                    className="px-3 py-4 text-xs font-extrabold uppercase tracking-wider text-black"
                  >
                    Short code
                  </th>
                  <th
                    scope="col"
                    className="px-3 py-4 text-xs font-extrabold uppercase tracking-wider text-black"
                  >
                    Expiration date
                  </th>
                  <th
                    scope="col"
                    className="px-3 py-4 text-xs font-extrabold uppercase tracking-wider text-black"
                  >
                    Status
                  </th>
                  <th
                    scope="col"
                    className="px-3 py-4 text-xs font-extrabold uppercase tracking-wider text-black"
                  >
                    Clicks
                  </th>

                  <th
                    scope="col"
                    className="px-3 py-4 text-xs font-extrabold uppercase tracking-wider text-black"
                  >
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y-2 divide-black/10">
                {tableMessage ? (
                  <TableMessageRow message={tableMessage} isLoading={isLoading} />
                ) : (
                  paginatedLinks.map((link) => {
                    const isExpired = isLinkExpired(link, now)
                    const statusDisplay = getStatusDisplay(isExpired, link.is_active)
                    return (
                      <tr key={link.short_code} className="hover:bg-orange-50">
                        <td className="max-w-[180px] lg:max-w-[210px] px-3 py-4">
                          <a
                            href={link.original_url}
                            target="_blank"
                            rel="noreferrer"
                            title={link.original_url}
                            className="block truncate font-medium text-black underline decoration-orange-500 decoration-2 underline-offset-2 hover:text-orange-700"
                          >
                            {link.original_url}
                          </a>
                        </td>
                        <td className="whitespace-nowrap px-3 py-4">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => copyShortLink(link.short_code)}
                              aria-label={`Copy short link for ${link.short_code}`}
                              title={copiedCode === link.short_code ? "Copied!" : "Copy short link"}
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border-2 border-black bg-white text-black shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] hover:bg-orange-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600 cursor-pointer"
                            >
                              <FontAwesomeIcon
                                aria-hidden="true"
                                icon={copiedCode === link.short_code ? faCheck : faCopy}
                                className="h-3.5 w-3.5"
                              />
                            </button>

                            <button
                              type="button"
                              onClick={() => setSelectedQrLink(link)}
                              aria-label={`View QR code for ${link.short_code}`}
                              title="View QR Code"
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border-2 border-black bg-white text-black shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] hover:bg-orange-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600 cursor-pointer"
                            >
                              <FontAwesomeIcon
                                aria-hidden="true"
                                icon={faQrcode}
                                className="h-3.5 w-3.5"
                              />
                            </button>

                            <a
                              href={`/l/${encodeURIComponent(link.short_code)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={link.short_code}
                              className="inline-block max-w-[140px] sm:max-w-[160px] truncate align-bottom rounded-md border-2 border-black bg-white px-2 py-1 font-mono text-sm font-bold text-black shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] hover:bg-orange-100"
                            >
                              {link.short_code}
                            </a>
                          </div>
                        </td>
                        <td className="whitespace-pre-line px-3 py-4 font-medium text-xs text-gray-500">
                          {formatExpiration(link.expires_at)}
                        </td>

                        <td className="whitespace-nowrap px-3 py-4">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={link.is_active}
                            aria-label={
                              statusDisplay.toggleAction
                                ? `${statusDisplay.toggleAction} ${link.short_code}`
                                : `${link.short_code} has expired`
                            }
                            title={
                              isExpired
                                ? "Expired links cannot be activated or deactivated"
                                : undefined
                            }
                            disabled={isExpired || updatingCode !== null} // if link is expired disable
                            onClick={() => toggleLinkStatus(link)}
                            className={`inline-flex items-center gap-2 rounded-full border-2 border-black px-3 py-1 text-xs font-extrabold uppercase tracking-wide shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer ${statusDisplay.buttonClass}`}
                          >
                            {statusDisplay.label}
                          </button>
                        </td>
                        <td className="whitespace-nowrap px-3 py-4 text-sm font-medium text-gray-700">
                          {formatClicks(link.clicks)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-4">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              aria-label={`Edit ${link.short_code}`}
                              onClick={() => handleOpenEdit(link)}
                              disabled={editingCode !== null}
                              title="Edit link"
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border-2 border-black bg-white text-black shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] hover:bg-orange-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600 cursor-pointer disabled:cursor-wait disabled:opacity-60"
                            >
                              <FontAwesomeIcon
                                aria-hidden="true"
                                icon={faPenToSquare}
                                className="h-3.5 w-3.5"
                              />
                            </button>
                            <button
                              type="button"
                              aria-label={`Delete ${link.short_code}`}
                              onClick={() => setLinkToDelete(link)}
                              disabled={deletingCode !== null}
                              title="Delete link"
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border-2 border-black bg-white text-black shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] hover:bg-red-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 cursor-pointer disabled:cursor-wait disabled:opacity-60"
                            >
                              <FontAwesomeIcon
                                aria-hidden="true"
                                icon={faTrash}
                                className="h-3.5 w-3.5 text-red-700"
                              />
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Pagination: controls (start) */}
      {showPagination && (
        <nav
          aria-label="Links pagination"
          className="mt-8 flex flex-wrap items-center justify-between gap-3"
        >
          <p className="font-mono text-sm font-bold text-gray-600" aria-live="polite">
            Showing {startIndex + 1}–{Math.min(endIndex, filteredLinks.length)} of{" "}
            {filteredLinks.length} links
          </p>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrevious}
              disabled={page === 1}
              className={paginationButtonClass}
            >
              Previous
            </button>

            <span className="px-2 font-mono text-sm font-bold text-black">
              Page {page} of {totalPages}
            </span>

            <button
              type="button"
              onClick={handleNext}
              disabled={page === totalPages}
              className={paginationButtonClass}
            >
              Next
            </button>
          </div>
        </nav>
      )}
      {/* Pagination: controls (end) */}

      {/* QR Code Modal */}
      {selectedQrLink && (
        <dialog
          open
          aria-labelledby="qr-modal-title"
          className="fixed inset-0 z-50 m-0 flex h-full w-full max-h-none max-w-none items-center justify-center border-0 bg-transparent p-4 animate-in fade-in duration-200"
        >
          {/* Backdrop button for accessible dismissal */}
          <button
            type="button"
            aria-label="Close QR Modal"
            tabIndex={-1}
            className="fixed inset-0 bg-black/60 backdrop-blur-sm border-0 cursor-default"
            onClick={() => setSelectedQrLink(null)}
          />
          <div className="relative z-10 w-full max-w-sm rounded-3xl border-2 border-black bg-white p-6 shadow-[6px_6px_0px_0px_rgba(0,0,0,1)]">
            <div className="flex items-center justify-between mb-4 border-b-2 border-black/10 pb-3">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg border-2 border-black bg-orange-100 text-black">
                  <FontAwesomeIcon icon={faQrcode} />
                </span>
                <h3 id="qr-modal-title" className="text-lg font-extrabold text-black">
                  QR Code
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedQrLink(null)}
                aria-label="Close modal"
                className="flex h-8 w-8 items-center justify-center rounded-lg border-2 border-black text-black hover:bg-orange-100 cursor-pointer transition-colors"
              >
                <FontAwesomeIcon icon={faXmark} />
              </button>
            </div>

            <div className="flex justify-center">
              <QRCodeDisplay
                value={`${typeof window !== "undefined" ? window.location.origin : ""}/l/${encodeURIComponent(selectedQrLink.short_code)}`}
                filename={`qr-${selectedQrLink.short_code}`}
              />
            </div>
          </div>
        </dialog>
      )}

      {/* Delete Confirmation Modal */}
      {linkToDelete && (
        <DeleteConfirmDialog
          link={linkToDelete}
          isDeleting={deletingCode !== null}
          onCancel={handleCancelDelete}
          onConfirm={() => void handleConfirmDelete()}
        />
      )}

      {linkToEdit && (
        <EditLinkDialog
          link={linkToEdit}
          isSaving={editingCode !== null}
          saveError={editError}
          onCancel={handleCancelEdit}
          onSave={(changes) => void handleSaveEdit(changes)}
        />
      )}

      {/* Create Link Modal */}
      <GenerateLinkForm
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        onSuccess={(newLink) => {
          setLinks((prev) => [{ ...newLink, clicks: 0 }, ...prev])
          setCurrentPage(1)
          setSuccessNotification(`Short link "/l/${newLink.short_code}" created successfully!`)
          setTimeout(() => setSuccessNotification(null), 4000)
        }}
      />
    </section>
  )
}
