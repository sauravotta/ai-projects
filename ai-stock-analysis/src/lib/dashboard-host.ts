export function isLocalRequest(request: Request): boolean {
  const host = request.headers.get("host") ?? "";
  return /^(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(host);
}
