import { NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const AUTH_COOKIE_NAME = "locomap_token";

export function getConfiguredSecret(): string | undefined {
  const s = process.env.LOCOMAP_SECRET?.trim();
  return s && s.length > 0 ? s : undefined;
}

export async function isRequestAuthorized(req: NextRequest): Promise<boolean> {
  const secret = getConfiguredSecret();
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  // 1. Check OwnTracks / API secret token
  if (secret) {
    const urlToken = new URL(req.url).searchParams.get("token");
    if (urlToken && urlToken === secret) return true;

    const headerToken = req.headers.get("x-locomap-token");
    if (headerToken && headerToken === secret) return true;

    const authHeader = req.headers.get("authorization");
    if (authHeader?.startsWith("Bearer ")) {
      const bearer = authHeader.slice(7).trim();
      if (bearer === secret) return true;
    }

    const cookieToken = req.cookies.get(AUTH_COOKIE_NAME)?.value;
    if (cookieToken && cookieToken === secret) return true;
  }

  // 2. Check Supabase JWT (Google Sign-In session)
  if (supabaseUrl && supabaseKey) {
    const authHeader = req.headers.get("authorization");
    if (authHeader?.startsWith("Bearer ")) {
      const jwt = authHeader.slice(7).trim();
      const sb = createClient(supabaseUrl, supabaseKey);
      const { data, error } = await sb.auth.getUser(jwt);
      if (!error && data.user) return true;
    }
  }

  // 3. If neither LOCOMAP_SECRET nor Supabase Auth is configured, allow local dev
  if (!secret && !(supabaseUrl && supabaseKey)) {
    return true;
  }

  return false;
}
