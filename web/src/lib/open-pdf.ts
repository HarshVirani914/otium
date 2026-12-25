import { macApp } from "@/core/mac-app"

/** Shows a PDF a command gave as base64: in the Mac's own viewer in the app, in a new tab in a browser. */
export async function openPdf(content: string, name: string): Promise<void> {
  if (macApp) return macApp.showPdf(name, content)
  const bytes = Uint8Array.from(atob(content), (c) => c.charCodeAt(0))
  window.open(URL.createObjectURL(new Blob([bytes], { type: "application/pdf" })), "_blank", "noopener")
}
