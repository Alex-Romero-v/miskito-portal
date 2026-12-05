import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { jwtVerify } from "jose";

const SESSION_COOKIE_NAME = "vm_admin_session";
const MUTATING_METHODS = new Set(["POST", "PATCH", "PUT", "DELETE"]);

async function hasValidAdminCookie(req: NextRequest): Promise<boolean> {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const secret = process.env.SESSION_SECRET;
  if (!token || !secret) return false;
  try {
    const key = new TextEncoder().encode(secret);
    const { payload } = await jwtVerify(token, key, { algorithms: ["HS256"] });
    return Boolean(payload.sub && typeof payload.email === "string");
  } catch {
    return false;
  }
}

/**
 * Defensa adicional contra CSRF en endpoints mutadores del admin:
 * rechaza peticiones de navegador con Origin distinto al origen actual
 * o Sec-Fetch-Site: cross-site (permite clientes CLI sin Origin).
 */
function hasInvalidCrossSiteOrigin(req: NextRequest): boolean {
  if (!MUTATING_METHODS.has(req.method.toUpperCase())) return false;
  const secFetchSite = req.headers.get("sec-fetch-site")?.toLowerCase();
  if (secFetchSite === "cross-site") return true;
  const origin = req.headers.get("origin");
  if (!origin) return false;
  return origin !== req.nextUrl.origin;
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (
    pathname === "/admin/login" ||
    pathname === "/api/admin/auth/login" ||
    pathname === "/api/admin/auth/logout"
  ) {
    if (pathname.startsWith("/api/admin/") && hasInvalidCrossSiteOrigin(req)) {
      return NextResponse.json(
        { error: "csrf_rejected" },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      );
    }
    return NextResponse.next();
  }

  if (pathname.startsWith("/api/admin/")) {
    if (hasInvalidCrossSiteOrigin(req)) {
      return NextResponse.json(
        { error: "csrf_rejected" },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      );
    }
    const ok = await hasValidAdminCookie(req);
    if (!ok) {
      return NextResponse.json(
        { error: "unauthorized" },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }
    return NextResponse.next();
  }

  if (pathname === "/admin" || pathname.startsWith("/admin/")) {
    const ok = await hasValidAdminCookie(req);
    if (!ok) {
      const loginUrl = req.nextUrl.clone();
      loginUrl.pathname = "/admin/login";
      loginUrl.search = "";
      return NextResponse.redirect(loginUrl);
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/admin/:path*", "/api/admin/:path*"],
};
