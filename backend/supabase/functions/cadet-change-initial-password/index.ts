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
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return respond(req, { error: "Sign in first." }, 401);
    }
    const body = await req.json();
    const newPassword = body?.newPassword;
    if (typeof newPassword !== "string" || newPassword.length < 10 || newPassword.length > 128) {
      return respond(req, { error: "Choose a password with at least 10 characters." }, 400);
    }

    const url = Deno.env.get("SUPABASE_URL");
    const pubKey = publishableKey();
    const secret = serverSecret();
    if (!url || !pubKey || !secret) {
      return respond(req, { error: "Password service is not configured." }, 500);
    }

    const caller = createClient(url, pubKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await caller.auth.getUser();
    if (authError || !authData.user) return respond(req, { error: "Sign in first." }, 401);

    const admin = adminClient(url, secret);
    const { data: profile, error: profileError } = await admin.from("profiles")
      .select("role, cadet_id, must_change_password")
      .eq("id", authData.user.id).maybeSingle();
    if (profileError) return respond(req, { error: "Could not verify cadet profile." }, 500);
    if (profile?.role !== "cadet" || !profile.cadet_id) {
      return respond(req, { error: "This action is only for cadet accounts." }, 403);
    }
    if (profile.must_change_password !== true) {
      return respond(req, { error: "The first-login password change is not pending." }, 409);
    }

    // Change Auth password first. If the DB update fails, the function returns an
    // explicit recovery error; the cadet can retry while the DB gate remains closed.
    const { error: passwordError } = await admin.auth.admin.updateUserById(authData.user.id, {
      password: newPassword,
      app_metadata: { ...authData.user.app_metadata, account_type: "cadet", must_change_password: false },
    });
    if (passwordError) return respond(req, { error: "Could not update the password." }, 400);

    const { error: flagError } = await admin.from("profiles")
      .update({ must_change_password: false })
      .eq("id", authData.user.id)
      .eq("must_change_password", true);
    if (flagError) {
      return respond(req, {
        error: "Password changed, but the database access flag could not be updated. Contact the ANO before retrying.",
      }, 500);
    }

    const { error: auditError } = await admin.from("audit_log").insert({
      actor_id: authData.user.id,
      action: "cadet_initial_password_changed",
      table_name: "profiles",
      record_id: profile.cadet_id,
      details: {},
    });

    const { error: signOutError } = await admin.auth.admin.signOut(authHeader.slice(7), "global");
    return respond(req, {
      success: true,
      auditRecorded: !auditError,
      sessionsRevoked: !signOutError,
      message: "Password changed. Sign in again with your new password.",
    });
  } catch {
    return respond(req, { error: "Invalid request." }, 400);
  }
});
