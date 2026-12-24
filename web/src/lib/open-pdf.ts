/** Opens a PDF a command gave as base64 in a new tab. */
export function openPdf(content: string): void {
  const bytes = Uint8Array.from(atob(content), (c) => c.charCodeAt(0))
  window.open(URL.createObjectURL(new Blob([bytes], { type: "application/pdf" })), "_blank", "noopener")
}
