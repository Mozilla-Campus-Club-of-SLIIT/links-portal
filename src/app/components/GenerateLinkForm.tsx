"use client"

import React, { useState, useEffect } from "react"
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome"
import {
  faLink,
  faCheck,
  faGlobe,
  faCopy,
  faArrowUpRightFromSquare,
  faRotateRight,
  faTriangleExclamation,
  faXmark,
  faCalendarDays,
} from "@fortawesome/free-solid-svg-icons"
import { supabase } from "@/lib/supabase"
import { getDestinationUrlError } from "@/lib/urlValidation"
import QRCodeDisplay from "./QRCodeDisplay"

const SLUG_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"
const SLUG_LENGTH = 6
const MAX_GENERATE_ATTEMPTS = 5
const UNIQUE_VIOLATION = "23505"
const CUSTOM_CODE_PATTERN = /^[A-Za-z0-9_-]+$/

function generateShortCode(length = SLUG_LENGTH): string {
  const bytes = new Uint8Array(length)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => SLUG_ALPHABET[b % SLUG_ALPHABET.length]).join("")
}

function getMinDateTimeLocal(): string {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, "0")
  const day = String(now.getDate()).padStart(2, "0")
  const hours = String(now.getHours()).padStart(2, "0")
  const minutes = String(now.getMinutes()).padStart(2, "0")
  return `${year}-${month}-${day}T${hours}:${minutes}`
}

function resolveExpiresAt(
  hasExpiration: boolean,
  expiresAt: string,
): { value: string | null; error: string | null } {
  if (!hasExpiration || !expiresAt) {
    return { value: null, error: null }
  }

  const parsedDate = new Date(expiresAt)
  if (Number.isNaN(parsedDate.getTime()) || parsedDate.getTime() <= Date.now()) {
    return { value: null, error: "Expiration date and time must be in the future." }
  }

  return { value: parsedDate.toISOString(), error: null }
}

interface InsertResult {
  code: string | null
  error: string | null
}

async function insertShortLink(
  destination: string,
  customCode: string,
  isActive: boolean,
  expiresAt: string | null,
): Promise<InsertResult> {
  const attempts = customCode ? 1 : MAX_GENERATE_ATTEMPTS
  for (let i = 0; i < attempts; i++) {
    const code = customCode || generateShortCode()
    const { error } = await supabase.from("links").insert({
      original_url: destination,
      short_code: code,
      is_active: isActive,
      expires_at: expiresAt,
    })

    if (!error) {
      return { code, error: null }
    }

    if (error.code !== UNIQUE_VIOLATION) {
      return { code: null, error: error.message || "Failed to create link." }
    }

    if (customCode) {
      return {
        code: null,
        error: `The short code "${customCode}" is already taken. Please choose another.`,
      }
    }
  }

  return { code: null, error: "Could not generate a unique short code. Please try again." }
}

export interface CreatedLinkData {
  url: string
  code: string
  originalUrl: string
  isActive: boolean
}

export interface GenerateLinkFormProps {
  isOpen?: boolean
  onClose?: () => void
  onSuccess?: (createdLink: {
    original_url: string
    short_code: string
    expires_at: string | null
    is_active: boolean
    created_at: string
  }) => void
}

export default function GenerateLinkForm({
  isOpen,
  onClose,
  onSuccess,
}: Readonly<GenerateLinkFormProps> = {}) {
  const [originalUrl, setOriginalUrl] = useState("")
  const [shortCode, setShortCode] = useState("")
  const [isActive, setIsActive] = useState(true)
  const [hasExpiration, setHasExpiration] = useState(false)
  const [expiresAt, setExpiresAt] = useState("")
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [createdLink, setCreatedLink] = useState<CreatedLinkData | null>(null)
  const [copied, setCopied] = useState(false)

  const isModal = isOpen !== undefined

  // Handle ESC key dismiss when operating as a modal
  useEffect(() => {
    if (!isOpen || !onClose) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [isOpen, onClose])

  if (isModal && !isOpen) {
    return null
  }

  const handleReset = () => {
    setOriginalUrl("")
    setShortCode("")
    setIsActive(true)
    setHasExpiration(false)
    setExpiresAt("")
    setCreatedLink(null)
    setCopied(false)
    setErrorMessage(null)
  }

  const handleToggleExpiration = () => {
    const next = !hasExpiration
    setHasExpiration(next)
    if (!next) {
      setExpiresAt("")
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMessage(null)

    const destination = originalUrl.trim()
    const destinationError = getDestinationUrlError(destination)
    if (destinationError) {
      setErrorMessage(destinationError)
      return
    }

    const customCode = shortCode.trim()
    if (customCode && !CUSTOM_CODE_PATTERN.test(customCode)) {
      setErrorMessage(
        "Custom short code may only contain letters, numbers, hyphens and underscores.",
      )
      return
    }

    const { value: resolvedExpiresAt, error: expirationError } = resolveExpiresAt(
      hasExpiration,
      expiresAt,
    )
    if (expirationError) {
      setErrorMessage(expirationError)
      return
    }

    setIsSubmitting(true)
    try {
      const { code, error } = await insertShortLink(
        destination,
        customCode,
        isActive,
        resolvedExpiresAt,
      )
      if (error || !code) {
        setErrorMessage(error || "Failed to create link.")
        return
      }

      const newRecord = {
        original_url: destination,
        short_code: code,
        expires_at: resolvedExpiresAt,
        is_active: isActive,
        created_at: new Date().toISOString(),
      }

      handleReset()

      if (onSuccess) {
        onSuccess(newRecord)
      }

      if (onClose) {
        onClose()
        return
      }

      setCreatedLink({
        url: `${window.location.origin}/l/${code}`,
        code,
        originalUrl: destination,
        isActive,
      })
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Unexpected error creating link.")
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleCopy = async () => {
    if (!createdLink) return
    try {
      await navigator.clipboard.writeText(createdLink.url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch (error) {
      console.error("Failed to copy short link:", error)
      setCopied(false)
    }
  }

  const formContent = (
    <div className="w-full max-w-md mx-auto relative group/form">
      {/* Orange shadow */}
      <div className="absolute inset-0 bg-orange-500 rounded-3xl transform translate-x-3 translate-y-3 pointer-events-none" />

      {/* Main Form Card */}
      <div className="relative bg-white border-2 border-black rounded-3xl p-6 sm:p-8">
        {/* Header */}
        <div className="mb-6 flex items-start justify-between">
          <div>
            <h2 className="text-2xl font-extrabold text-black tracking-tight">Create Short Link</h2>
            <p className="text-gray-600 mt-1 text-xs sm:text-sm font-medium">
              Enter destination URL to generate a shortened link.
            </p>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border-2 border-black text-black hover:bg-orange-100 transition-colors cursor-pointer"
            >
              <FontAwesomeIcon icon={faXmark} />
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Destination URL */}
          <div className="space-y-1.5">
            <label
              htmlFor="original_url"
              className="block text-xs font-bold uppercase tracking-wider text-black"
            >
              Destination URL <span className="text-orange-500">*</span>
            </label>
            <div className="relative group">
              <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-black">
                <FontAwesomeIcon icon={faGlobe} className="text-sm" />
              </div>
              <input
                type="url"
                id="original_url"
                required
                value={originalUrl}
                onChange={(e) => setOriginalUrl(e.target.value)}
                className="w-full pl-10 pr-3.5 py-2.5 bg-white border-2 border-black rounded-xl outline-none focus:shadow-[3px_3px_0px_0px_rgba(249,115,22,1)] transition-shadow text-black placeholder-gray-400 text-sm font-medium"
                placeholder="https://example.com/very/long/path..."
              />
            </div>
          </div>

          {/* Short Code (Optional) */}
          <div className="space-y-1.5">
            <label
              htmlFor="short_code"
              className="block text-xs font-bold uppercase tracking-wider text-black"
            >
              Custom Short Code{" "}
              <span className="text-gray-500 font-normal lowercase">(optional)</span>
            </label>
            <div className="relative group">
              <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-black">
                <FontAwesomeIcon icon={faLink} className="text-sm" />
              </div>
              <input
                type="text"
                id="short_code"
                value={shortCode}
                onChange={(e) => setShortCode(e.target.value)}
                className="w-full pl-10 pr-3.5 py-2.5 bg-white border-2 border-black rounded-xl outline-none focus:shadow-[3px_3px_0px_0px_rgba(249,115,22,1)] transition-shadow text-black placeholder-gray-400 text-sm font-medium"
                placeholder="e.g. event2026"
              />
            </div>
            <p className="text-[11px] text-gray-500 pl-0.5">
              Leave blank to automatically generate a random 6-character code.
            </p>
          </div>

          {/* Active Status Toggle */}
          <div className="flex items-center justify-between p-3.5 bg-white border-2 border-black rounded-xl hover:shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] transition-shadow">
            <div>
              <label
                htmlFor="is_active"
                className="block text-xs font-bold uppercase tracking-wider text-black cursor-pointer"
              >
                Active Status
              </label>
              <p className="text-[11px] text-gray-600 font-medium mt-0.5">
                Disable to pause redirection immediately.
              </p>
            </div>
            <button
              type="button"
              id="is_active"
              role="switch"
              aria-checked={isActive}
              onClick={() => setIsActive(!isActive)}
              className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-300 ease-in-out focus:outline-none focus:ring-2 focus:ring-orange-500 focus:ring-offset-1 ${
                isActive ? "bg-orange-500" : "bg-gray-300 hover:bg-gray-400"
              }`}
            >
              <span
                aria-hidden="true"
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-300 ease-in-out flex items-center justify-center ${
                  isActive ? "translate-x-5" : "translate-x-0"
                }`}
              >
                {isActive && (
                  <FontAwesomeIcon icon={faCheck} className="text-[9px] text-orange-500" />
                )}
              </span>
            </button>
          </div>

          {/* Expiration Date Toggle & Input */}
          <div className="p-3.5 bg-white border-2 border-black rounded-xl hover:shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] transition-shadow space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <label
                  htmlFor="has_expiration"
                  className="block text-xs font-bold uppercase tracking-wider text-black cursor-pointer"
                >
                  Set Expiration Date
                </label>
                <p
                  id="has_expiration_help"
                  className="text-[11px] text-gray-600 font-medium mt-0.5"
                >
                  Default is &quot;Never&quot;. Enable this to automatically expire the link.
                </p>
              </div>
              <button
                type="button"
                id="has_expiration"
                role="switch"
                aria-checked={hasExpiration}
                aria-describedby="has_expiration_help"
                onClick={handleToggleExpiration}
                className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-300 ease-in-out focus:outline-none focus:ring-2 focus:ring-orange-500 focus:ring-offset-1 ${
                  hasExpiration ? "bg-orange-500" : "bg-gray-300 hover:bg-gray-400"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`flex h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-300 ease-in-out items-center justify-center ${
                    hasExpiration ? "translate-x-5" : "translate-x-0"
                  }`}
                >
                  {hasExpiration && (
                    <FontAwesomeIcon icon={faCheck} className="text-[9px] text-orange-500" />
                  )}
                </span>
              </button>
            </div>

            {hasExpiration && (
              <div className="space-y-1.5 pt-3 border-t-2 border-dashed border-gray-200">
                <label
                  htmlFor="expires_at"
                  className="block text-xs font-bold uppercase tracking-wider text-black"
                >
                  Expiration Date &amp; Time <span className="text-orange-500">*</span>
                </label>
                <div className="relative group">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-black">
                    <FontAwesomeIcon icon={faCalendarDays} className="text-sm" aria-hidden="true" />
                  </div>
                  <input
                    type="datetime-local"
                    id="expires_at"
                    required
                    min={getMinDateTimeLocal()}
                    value={expiresAt}
                    onChange={(e) => setExpiresAt(e.target.value)}
                    className="w-full pl-10 pr-3.5 py-2.5 bg-white border-2 border-black rounded-xl outline-none focus:shadow-[3px_3px_0px_0px_rgba(249,115,22,1)] transition-shadow text-black text-sm font-medium"
                  />
                </div>
              </div>
            )}
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="p-3 bg-white border-2 border-black rounded-xl shadow-[3px_3px_0px_0px_rgba(239,68,68,1)] text-xs font-bold text-red-600 flex items-start gap-2"
            >
              <FontAwesomeIcon icon={faTriangleExclamation} className="mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          <div className="pt-2">
            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full bg-white border-2 border-black text-black font-extrabold rounded-xl py-3 px-4 shadow-[3px_3px_0px_0px_rgba(249,115,22,1)] active:shadow-none active:translate-y-0.5 active:translate-x-0.5 transition-all flex items-center justify-center hover:-translate-y-0.5 hover:-translate-x-0.5 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
            >
              <span>{isSubmitting ? "Generating..." : "Generate Short Link"}</span>
            </button>
          </div>
        </form>
      </div>

      {/* Standalone Result Card (Only rendered when not operating in a modal) */}
      {!isModal && createdLink && (
        <output className="block mt-8 relative group/success">
          <div className="absolute inset-0 bg-black rounded-3xl transform translate-x-3 translate-y-3 pointer-events-none" />
          <div className="relative bg-white border-2 border-black rounded-3xl p-6 space-y-5">
            <div className="flex items-center justify-between border-b-2 border-gray-100 pb-3">
              <h3 className="text-lg font-extrabold text-black">Link Created!</h3>
              <button
                type="button"
                onClick={handleReset}
                className="text-xs text-gray-500 hover:text-black flex items-center space-x-1 font-semibold transition-colors cursor-pointer"
              >
                <FontAwesomeIcon icon={faRotateRight} className="w-3 h-3" />
                <span>Reset</span>
              </button>
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs font-bold text-gray-600 uppercase tracking-wider">
                Your Short Link
              </span>
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="flex-1 bg-gray-50 border-2 border-black rounded-xl px-3.5 py-2.5 font-mono text-sm font-bold text-black truncate select-all">
                  {createdLink.url}
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="flex-1 sm:flex-none flex items-center justify-center space-x-1.5 bg-orange-500 hover:bg-orange-600 text-white font-bold py-2.5 px-4 rounded-xl border-2 border-black shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] text-xs cursor-pointer"
                  >
                    <FontAwesomeIcon icon={copied ? faCheck : faCopy} className="w-3.5 h-3.5" />
                    <span>{copied ? "Copied!" : "Copy"}</span>
                  </button>
                  <a
                    href={createdLink.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-center bg-white hover:bg-gray-100 text-black font-bold py-2.5 px-3 rounded-xl border-2 border-black shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] text-xs"
                    title="Open link in new tab"
                  >
                    <FontAwesomeIcon icon={faArrowUpRightFromSquare} className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            </div>

            <div className="pt-2 border-t-2 border-dashed border-gray-200">
              <QRCodeDisplay
                value={createdLink.url}
                size={170}
                filename={`qr-${createdLink.code}`}
              />
            </div>
          </div>
        </output>
      )}
    </div>
  )

  if (isModal) {
    return (
      <dialog
        open
        aria-label="Create Short Link Modal"
        className="fixed inset-0 z-50 m-0 flex h-full w-full max-h-none max-w-none items-center justify-center border-0 bg-transparent p-4 overflow-y-auto"
      >
        {/* Backdrop button for accessible dismissal */}
        <button
          type="button"
          aria-label="Close dialog"
          tabIndex={-1}
          className="fixed inset-0 bg-black/60 backdrop-blur-sm border-0 cursor-default"
          onClick={onClose}
        />
        <div className="relative z-10 w-full max-w-md my-8">{formContent}</div>
      </dialog>
    )
  }

  return formContent
}
