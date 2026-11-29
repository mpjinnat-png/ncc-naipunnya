import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

function allowedOrigins(): string[] {
  return (Deno.env.get("ALLOWED_ORIGINS") ?? "")
    .split(",").map((value) => value.trim()).filter(Boolean);
}
function corsHeaders(req: Request): HeadersInit {
  const origin = req.headers.get("Origin");
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
  if (origin && allowedOrigins().includes(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}
function originAllowed(req: Request): boolean {
  const origin = req.headers.get("Origin");
  return !origin || allowedOrigins().includes(origin);
}
function respond(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders(req),
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}
function keyMap(name: string): Record<string, string> {
  const raw = Deno.env.get(name);
  if (!raw) return {};
  try {
    const value = JSON.parse(raw);
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}
function publishableKey(): string | undefined {
  return keyMap("SUPABASE_PUBLISHABLE_KEYS").default
    ?? Deno.env.get("SUPABASE_ANON_KEY");
}
function serverSecret(): string | undefined {
  return keyMap("SUPABASE_SECRET_KEYS")["naipunnya-ncc-secure-server"]
    ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
}
function adminClient(url: string, secret: string) {
  return createClient(url, secret, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
function validEnrolment(value: unknown): value is string {
  return typeof value === "string" && /^[A-Z0-9-]{6,40}$/.test(value);
}

Deno.serve(async (req) => {
  if (!originAllowed(req)) return respond(req, { error: "Origin not allowed." }, 403);
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  if (req.method !== "POST") return respond(req, { error: "Method not allowed." }, 405);

  try {
    const body = await req.json();
    const reg = String(body?.enrolmentNumber ?? "").trim().toUpperCase();
    const password = body?.password;
    if (!validEnrolment(reg) || typeof password !== "string" || password.length < 1 || password.length > 128) {
      return respond(req, { error: "Invalid enrolment number or password." }, 400);
    }

    const url = Deno.env.get("SUPABASE_URL");
    const pubKey = publishableKey();
    const secret = serverSecret();
    if (!url || !pubKey || !secret) {
      return respond(req, { error: "Authentication service is not configured." }, 500);
    }

    const internalEmail = `${reg.toLowerCase()}@cadet.naipunnyacollege.invalid`;
    const auth = createClient(url, pubKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await auth.auth.signInWithPassword({
      email: internalEmail,
      password,
    });
    if (error || !data.user || !data.session) {
      return respond(req, { error: "Invalid enrolment number or password." }, 401);
    }

    const admin = adminClient(url, secret);
    const { data: profile, error: profileError } = await admin.from("profiles")
      .select("role, cadet_id, must_change_password")
      .eq("id", data.user.id).maybeSingle();

    if (profileError || profile?.role !== "cadet" || profile.cadet_id !== reg) {
      await admin.auth.admin.signOut(data.session.access_token, "global");
      return respond(req, { error: "Invalid enrolment number or password." }, 401);
    }

    return respond(req, {
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
      token_type: data.session.token_type,
      expires_in: data.session.expires_in,
      must_change_password: profile.must_change_password === true,
      user: { id: data.user.id, role: "cadet", cadet_id: profile.cadet_id },
    });
  } catch {
    return respond(req, { error: "Invalid request." }, 400);
  }
});
