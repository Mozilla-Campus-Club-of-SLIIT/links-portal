import React from "react"
import LinksTable from "@/app/admin/components/LinksTable"
import { Metadata } from "next"
import LogoutButton from "../components/LogoutButton"

export const metadata: Metadata = {
  title: "Admin Dashboard | Links Portal",
  description: "Create and manage short links",
}

export default function AdminDashboardPage() {
  return (
    <main className="min-h-screen relative overflow-hidden flex flex-col justify-center bg-gradient-animation py-12 px-4 sm:px-6 lg:px-8">
      {/* Animated background elements */}
      <div className="background-animation">
        <div className="circle circle-1"></div>
        <div className="circle circle-2"></div>
        <div className="circle circle-3"></div>
        <div className="circle circle-4"></div>
      </div>

      <div className="max-w-7xl mx-auto relative z-10 w-full">
        <div className="mx-auto mb-4 flex w-full max-w-5xl justify-end">
          <LogoutButton />
        </div>
        <div className="text-center mb-10">
          <h1 className="text-4xl md:text-5xl font-extrabold text-black tracking-tight mb-2 mt-4">
            Dashboard
          </h1>
          <p className="text-gray-600 font-medium text-sm sm:text-base">
            Manage your link redirects and track generated short links.
          </p>
        </div>
        <LinksTable />
      </div>
    </main>
  )
}
