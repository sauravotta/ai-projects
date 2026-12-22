import { cookies } from "next/headers";
import { checkPassword, createSession, sessionCookie } from "@/lib/dashboard-auth";
import { isLocalRequest } from "@/lib/dashboard-host";
import { dashboardPassword, MIN_DASHBOARD_PASSWORD_LENGTH } from "@/lib/dashboard-password";

let failures = 0;
let blockedUntil = 0;

export async function POST(request: Request) {
  const password = dashboardPassword();
  if (process.env.NODE_ENV === "production" || !isLocalRequest(request)) {
    return Response.json({ error: "Local development only." }, { status: 403 });
  }
  if (!password) return Response.json({ error: `Set DASHBOARD_PASSWORD to at least ${MIN_DASHBOARD_PASSWORD_LENGTH} characters in .env.local.` }, { status: 503 });
  const origin = request.headers.get("origin");
  if (origin !== `http://${request.headers.get("host")}`) {
    return Response.json({ error: "Invalid request origin." }, { status: 403 });
  }
  if (Date.now() < blockedUntil) return Response.json({ error: "Too many attempts. Try again later." }, { status: 429 });
  let candidate: unknown;
  try {
    const body: unknown = await request.json();
    candidate = typeof body === "object" && body !== null && "password" in body ? body.password : null;
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }
  if (typeof candidate !== "string" || candidate.length > 1024 || !checkPassword(candidate, password)) {
    failures += 1;
    if (failures >= 5) { blockedUntil = Date.now() + 60_000; failures = 0; }
    return Response.json({ error: "Invalid dashboard password." }, { status: 401 });
  }
  failures = 0;
  (await cookies()).set(sessionCookie.name, createSession(password), {
    httpOnly: true, sameSite: "strict", secure: false, path: "/", maxAge: sessionCookie.maxAge,
  });
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
