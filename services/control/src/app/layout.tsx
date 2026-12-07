import type { Metadata } from "next"
import "./globals.css"

export const metadata: Metadata = {
  title: "Gcode Control",
  description: "Access and model allowance for the Gcode terminal",
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>
}
