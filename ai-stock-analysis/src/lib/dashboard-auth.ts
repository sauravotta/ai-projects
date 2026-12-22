import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { dashboardPassword } from "./dashboard-password";
import { isLocalRequest } from "./dashboard-host";

const COOKIE_NAME = "stock_dashboard_session";
const SESSION_SECONDS = 12 * 60 * 60;

function sign(expiry: string, password: string): string {
  return createHmac("sha256", password).update(`dashboard:${expiry}`).digest("hex");
}

function equal(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function checkPassword(candidate: string, password: string): boolean {
  return equal(candidate, password);
}

export function createSession(password: string): string {
  const expiry = String(Math.floor(Date.now() / 1000) + SESSION_SECONDS);
  return `${expiry}.${sign(expiry, password)}`;
}

export function validSession(value: string | undefined, password: string): boolean {
  if (!value) return false;
  const [expiry, signature, extra] = value.split(".");
  if (extra !== undefined || !/^\d+$/.test(expiry ?? "") || !signature ||
      Number(expiry) <= Math.floor(Date.now() / 1000)) return false;
  return equal(signature, sign(expiry, password));
}

export async function authorized(request: Request): Promise<boolean> {
  const password = dashboardPassword();
  if (process.env.NODE_ENV === "production" || !password || !isLocalRequest(request)) return false;
  return validSession((await cookies()).get(COOKIE_NAME)?.value, password);
}

export const sessionCookie = { name: COOKIE_NAME, maxAge: SESSION_SECONDS };
