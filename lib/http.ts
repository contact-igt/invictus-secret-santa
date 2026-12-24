import "server-only";

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const headers = { "Cache-Control": "no-store" };

export async function respond(run: () => Promise<unknown>) {
  try {
    return Response.json(await run(), { headers });
  } catch (e) {
    if (e instanceof ApiError) return Response.json({ error: e.message }, { status: e.status, headers });
    // Only the message of our own errors is logged. No names, tokens or pairs.
    console.error("Request failed:", e instanceof Error ? e.message : "unknown");
    return Response.json({ error: "Something went wrong. Please try again." }, { status: 500, headers });
  }
}

export async function readBody(req: Request): Promise<Record<string, unknown>> {
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new ApiError(400, "Bad request.");
  return body;
}
