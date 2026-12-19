import { redirect } from "next/navigation"

// hardcoded list of redirects
// todo: maybe use a database to dynamically find the routes
const redirects = {
  instagram: "https://instagram.com/sliitmozilla",
  facebook: "https://facebook.com/sliitmozilla",
  linkedin: "https://linkedin.com/company/sliitmozilla",
  github: "https://github.com/Mozilla-Campus-Club-of-SLIIT",
  youtube: "https://youtube.com/@sliitmozilla",
  medium: "https://medium.com/@sliitmozilla",
  twitter: "https://x.com/mozillasliit",
  tiktok: "https://www.tiktok.com/@sliitmozilla",
  discord: "https://discord.gg/EqEUDnmkDZ",
  whatsapp: "https://chat.whatsapp.com/GWuuXpLpedtHUPMzO6AAAD",
  web: "https://www.sliitmozilla.org",
  join: "https://docs.google.com/forms/d/e/1FAIpQLSeI1CkiUVyG6SVCUOYr-ZdTRms_9iAB_LKE2w0m6Wl7_JY3pg/viewform?usp=header",
  ["holamozilla-2025"]: "https://forms.gle/arvimm6KUz6cAfbt9",
  contribute:
    "https://github.com/issues/assigned?q=org%3AMozilla-Campus-Club-of-SLIIT%20is%3Aissue%20is%3Aopen",
  ["github-prs"]:
    "https://github.com/issues/assigned?q=org%3AMozilla-Campus-Club-of-SLIIT%20is%3Apr",
} as Record<string, string>

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const slug = (await params).slug
  if (!Object.hasOwn(redirects, slug)) return new Response("Redirect not found", { status: 404 })
  const _redirect = redirects[slug]
  return redirect(_redirect)
}
