import { readState } from "@/agent/store";
import { authorized } from "@/lib/dashboard-auth";

export async function GET(request: Request) {
  if (!await authorized(request)) {
    return Response.json({ error: "Dashboard login required." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }
  try {
    const { accountId: _accountId, ...state } = await readState();
    void _accountId;
    return Response.json(state, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not read agent state:", error);
    return Response.json({ error: "Could not read saved agent state." }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
