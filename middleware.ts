import { NextResponse, type NextRequest } from "next/server";

const SESSION_COOKIES = ["gfp_hint", "gfp_rt"];

/**
 * Cloudflare caches by URL and ignores Next's `Vary: rsc` header. A prefetched
 * login response (`text/x-component`) was stored for `/login`, so a direct open
 * or refresh showed that payload instead of the page. These headers tell
 * Cloudflare not to store document or data responses.
 */
function fresh(response: NextResponse) {
  response.headers.set("CDN-Cache-Control", "no-store");
  response.headers.set("Cloudflare-CDN-Cache-Control", "no-store");
  return response;
}

export function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const gated =
    path.startsWith("/agent") || path.startsWith("/admin") || path.startsWith("/distributor");
  if (!gated || path === "/admin/login" || path.startsWith("/admin/login/")) {
    return fresh(NextResponse.next());
  }
  const signedIn = SESSION_COOKIES.some((name) => request.cookies.get(name)?.value);
  if (signedIn) {
    return fresh(NextResponse.next());
  }
  const login = path.startsWith("/admin") ? "/admin/login" : "/login";
  return fresh(NextResponse.redirect(new URL(login, request.url)));
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff2?)$).*)",
  ],
};
