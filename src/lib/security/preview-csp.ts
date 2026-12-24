/** Generated HTML is executable, untrusted content. Inline code is allowed so
 * visual comparisons remain interactive; navigation/forms/connects and all
 * network resource loading are denied. The iframe MUST also be sandboxed
 * without allow-same-origin; the direct HTTP endpoint supplies CSP sandbox.
 */
export const PREVIEW_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; object-src 'none'; frame-src 'none'; media-src data: blob:; base-uri 'none'; form-action 'none'";
export const PREVIEW_HEADERS: Record<string, string> = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store, max-age=0",
  "Content-Security-Policy": PREVIEW_CSP + "; sandbox allow-scripts; frame-ancestors 'none'",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
};

export function applyPreviewCsp(html: string): string {
  const policy = `<meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}"><meta name="referrer" content="no-referrer">`;
  // Insert before all user markup; do not depend on user-controlled <head>.
  return html.replace(/^(\s*<!doctype[^>]*>)?/i, (doctype) => `${doctype || "<!doctype html>"}${policy}`);
}
