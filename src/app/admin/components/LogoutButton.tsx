"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome"
import { faRightFromBracket, faSpinner } from "@fortawesome/free-solid-svg-icons"
import { supabase } from "@/lib/supabase"

export default function LogoutButton() {
  const router = useRouter()
  const [isSigningOut, setIsSigningOut] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleLogout() {
    if (isSigningOut) return

    setIsSigningOut(true)
    setError(null)

    try {
      const { error } = await supabase.auth.signOut()
      if (error) throw error

      router.replace("/")
      router.refresh()
    } catch (err) {
      console.error("Failed to sign out:", err)
      setError("Could not log out. Please try again.")
      setIsSigningOut(false) // only reset on failure; on success we're leaving the page
    }
  }

  return (
    <div className="flex flex-col items-end gap-2">
      <button
        type="button"
        onClick={() => void handleLogout()}
        disabled={isSigningOut}
        className="inline-flex items-center gap-2 rounded-xl border-2 border-black bg-white px-4 py-2 text-sm font-extrabold text-black shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] hover:bg-orange-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600 cursor-pointer disabled:cursor-wait disabled:opacity-60"
      >
        <FontAwesomeIcon
          aria-hidden="true"
          icon={isSigningOut ? faSpinner : faRightFromBracket}
          className={isSigningOut ? "animate-spin" : ""}
        />
        {isSigningOut ? "Logging out..." : "Log out"}
      </button>

      {error && (
        <p role="alert" className="text-sm font-semibold text-red-700">
          {error}
        </p>
      )}
    </div>
  )
}
