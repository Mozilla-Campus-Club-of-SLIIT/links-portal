import { NextResponse } from "next/server"

export const dynamic = "force-dynamic"

const ACCOUNTS_API_URL = process.env.ACCOUNTS_API_URL ?? "https://accounts.sliitmozilla.org"

export async function GET(request: Request) {
  const { origin } = new URL(request.url)
  const callbackUrl = `${origin}/api/auth/callback`
  const redirectTarget = `${ACCOUNTS_API_URL}/api/authorize?redirect=${encodeURIComponent(callbackUrl)}`

  return NextResponse.redirect(redirectTarget)
}
