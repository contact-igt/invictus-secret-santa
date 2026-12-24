export class ApiFailure extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** GET without a body, POST with one. */
export async function api<T>(path: string, body?: object): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: body ? "POST" : "GET",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body && JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    throw new ApiFailure(0, "No connection. Check your internet and try again.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiFailure(res.status, data.error ?? "Something went wrong. Please try again.");
  return data;
}
