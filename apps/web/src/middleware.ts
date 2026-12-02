import { NextResponse, type NextRequest } from "next/server";

/**
 * Presence gate for production navigation; API handlers validate the signed
 * session and select a per-user database before touching journal data.
 */
export const middleware = (request: NextRequest) => {
  const authRequired = Boolean(
    process.env.JOURNAL_PASSWORD || process.env.TRADE_JOURNAL_SSO_SECRET,
  );
  if (!authRequired) return NextResponse.next();

  const { pathname } = request.nextUrl;
  if (
    pathname === "/login" ||
    pathname === "/api/auth" ||
    pathname === "/api/auth/optionclarity"
  ) {
    return NextResponse.next();
  }

  const cookie = request.cookies.get("journal_session")?.value;
  if (!cookie?.startsWith("v2.")) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    return NextResponse.redirect(new URL("/login", request.url));
  }
  return NextResponse.next();
};

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
