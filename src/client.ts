const BASE_URL = "https://secure.splitwise.com/api/v3.0";

export class SplitwiseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SplitwiseError";
  }
}

/**
 * Extracts human-readable messages from Splitwise's `errors` shape, which is
 * either `{ base: string[] }`, `{ <field>: string[] }`, or `string[]`.
 */
function flattenErrors(errors: unknown): string[] {
  if (!errors) return [];
  if (Array.isArray(errors)) return errors.map(String);
  if (typeof errors === "object") {
    const out: string[] = [];
    for (const v of Object.values(errors as Record<string, unknown>)) {
      if (Array.isArray(v)) out.push(...v.map(String));
      else if (v != null) out.push(String(v));
    }
    return out;
  }
  return [String(errors)];
}

export class SplitwiseClient {
  constructor(
    private readonly apiKey: string,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly baseUrl: string = BASE_URL,
  ) {
    if (!apiKey) {
      throw new SplitwiseError(
        "SPLITWISE_API_KEY is not set. Generate a personal API key at " +
          "https://secure.splitwise.com/apps and set it in the MCP config.",
      );
    }
  }

  async get<T = unknown>(path: string, query?: Record<string, unknown>): Promise<T> {
    const url = new URL(this.baseUrl + path);
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
      }
    }
    return this.request<T>("GET", url.toString());
  }

  async post<T = unknown>(path: string, body?: Record<string, unknown>): Promise<T> {
    return this.request<T>("POST", this.baseUrl + path, body);
  }

  private async request<T>(
    method: string,
    url: string,
    body?: Record<string, unknown>,
  ): Promise<T> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.apiKey}`,
      Accept: "application/json",
    };
    let payload: string | undefined;
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      payload = JSON.stringify(body);
    }

    const res = await this.fetchImpl(url, { method, headers, body: payload });
    const text = await res.text();
    let data: unknown;
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      throw new SplitwiseError(
        `Splitwise returned non-JSON response (HTTP ${res.status}): ${text.slice(0, 300)}`,
      );
    }

    if (res.status === 401) {
      throw new SplitwiseError(
        "Unauthorized (401): the SPLITWISE_API_KEY is missing, invalid, or revoked.",
      );
    }
    if (!res.ok) {
      const msgs = flattenErrors((data as Record<string, unknown>)?.errors);
      throw new SplitwiseError(
        `Splitwise request failed (HTTP ${res.status})` +
          (msgs.length ? `: ${msgs.join("; ")}` : ""),
      );
    }

    // Splitwise quirk: HTTP 200 with non-empty `errors` or `success:false`
    // means the operation did NOT succeed.
    const obj = data as Record<string, unknown>;
    const errMsgs = flattenErrors(obj?.errors);
    if (errMsgs.length > 0) {
      throw new SplitwiseError(`Splitwise operation failed: ${errMsgs.join("; ")}`);
    }
    if (obj && "success" in obj && obj.success === false) {
      throw new SplitwiseError("Splitwise operation failed: success=false");
    }

    return data as T;
  }
}
