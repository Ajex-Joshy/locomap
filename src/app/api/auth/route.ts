import { NextRequest, NextResponse } from "next/server";
import {
  AUTH_COOKIE_NAME,
  getConfiguredSecret,
  isRequestAuthorized,
} from "@/lib/auth";

export async function GET(req: NextRequest) {
  const secret = getConfiguredSecret();
  const supabaseEnabled = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  );
  return NextResponse.json({
    authRequired: Boolean(secret),
    supabaseEnabled,
    authenticated: await isRequestAuthorized(req),
  });
}

export async function POST(req: NextRequest) {
  const secret = getConfiguredSecret();
  if (!secret) {
    return NextResponse.json({ ok: true, authRequired: false });
  }

  const body = await req.json().catch(() => ({}));
  const token = typeof body.token === "string" ? body.token.trim() : "";

  if (!token || token !== secret) {
    return NextResponse.json({ error: "Invalid secret token" }, { status: 401 });
  }

  const res = NextResponse.json({ ok: true });
  res.cookies.set(AUTH_COOKIE_NAME, secret, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365, // 1 year
  });
  return res;
}
