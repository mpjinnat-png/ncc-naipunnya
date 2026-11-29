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
      return respond(req, { error: "Authentication required." }, 401);
    }

    const url = Deno.env.get("SUPABASE_URL");
    const pubKey = publishableKey();
    const secret = serverSecret();
    if (!url || !pubKey || !secret) {
      return respond(req, { error: "Server is not configured." }, 500);
    }

    const caller = createClient(url, pubKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await caller.auth.getUser();
    if (authError || !authData.user) {
      return respond(req, { error: "Authentication required." }, 401);
    }

    const admin = adminClient(url, secret);
    const { data: actor, error: actorError } = await admin.from("profiles")
      .select("role").eq("id", authData.user.id).maybeSingle();
    if (actorError) return respond(req, { error: "Could not verify ANO permissions." }, 500);
    if (actor?.role !== "ano") return respond(req, { error: "Only the ANO can create cadet accounts." }, 403);

    const body = await req.json();
    const reg = String(body?.enrolmentNumber ?? "").trim().toUpperCase();
    const password = body?.initialPassword;
    if (!validEnrolment(reg) || typeof password !== "string" || password.length < 10 || password.length > 128) {
      return respond(req, { error: "Enter a valid enrolment number and a temporary password of at least 10 characters." }, 400);
    }

    const { data: cadet, error: cadetError } = await admin.from("cadets")
      .select("id, full_name, enrol_status").eq("id", reg).maybeSingle();
    if (cadetError) return respond(req, { error: "Could not read the official cadet register." }, 500);
    if (!cadet || cadet.enrol_status !== "Verified") {
      return respond(req, { error: "The cadet must exist in the official register and be Verified." }, 409);
    }

    const { data: existing, error: existingError } = await admin.from("profiles")
      .select("id").eq("cadet_id", cadet.id).maybeSingle();
    if (existingError) return respond(req, { error: "Could not check existing cadet accounts." }, 500);
    if (existing) return respond(req, { error: "A login account already exists for this cadet." }, 409);

    // This synthetic email must be tested with the dummy cadet before real provisioning.
    const internalEmail = `${reg.toLowerCase()}@cadet.naipunnyacollege.invalid`;
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email: internalEmail,
      password,
      email_confirm: true,
      user_metadata: { account_type: "cadet", enrolment_number: reg },
      app_metadata: { account_type: "cadet", must_change_password: true },
    });
    if (createError || !created.user) {
      return respond(req, { error: "Could not create the cadet login. Check Auth logs and whether this internal identity already exists." }, 409);
    }

    const { error: profileError } = await admin.from("profiles").insert({
      id: created.user.id,
      email: internalEmail,
      role: "cadet",
      cadet_id: cadet.id,
      full_name: cadet.full_name,
      must_change_password: true,
    });
    if (profileError) {
      const cleanup = await admin.auth.admin.deleteUser(created.user.id);
      return respond(req, {
        error: cleanup.error
          ? "Profile setup failed and Auth cleanup also failed. Inspect Auth users before retrying."
          : "Profile setup failed; the incomplete Auth account was removed.",
      }, 500);
    }

    const { error: auditError } = await admin.from("audit_log").insert({
      actor_id: authData.user.id,
      action: "cadet_auth_account_created",
      table_name: "profiles",
      record_id: cadet.id,
      details: { enrolment_number: reg },
    });
    if (auditError) {
      const profileCleanup = await admin.from("profiles").delete().eq("id", created.user.id);
      const authCleanup = await admin.auth.admin.deleteUser(created.user.id);
      return respond(req, {
        error: profileCleanup.error || authCleanup.error
          ? "Audit logging failed and rollback was incomplete. Inspect profiles and Auth users before retrying."
          : "Audit logging failed; the new account was rolled back.",
      }, 500);
    }

    return respond(req, {
      success: true,
      enrolmentNumber: reg,
      message: "Account created. Deliver the temporary password privately. The cadet must change it before dashboard access.",
    });
  } catch {
    return respond(req, { error: "Invalid request." }, 400);
  }
});
