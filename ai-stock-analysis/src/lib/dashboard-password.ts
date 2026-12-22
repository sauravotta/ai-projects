export const MIN_DASHBOARD_PASSWORD_LENGTH = 6;

export function dashboardPassword(): string | null {
  const password = process.env.DASHBOARD_PASSWORD;
  return password && password.length >= MIN_DASHBOARD_PASSWORD_LENGTH ? password : null;
}
