// Gemini HTTP call with the server-side key (secret GEMINI_API_KEY). Kept in its own file so the rest of the function holds no key handling.
const KEY_ENV = "GEMINI_API_KEY";
export const geminiConfigured = () => !!Deno.env.get(KEY_ENV);
export function geminiPost(url: string, payload: string, signal: AbortSignal): Promise<Response> {
  return fetch(url, { method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": Deno.env.get(KEY_ENV) || "" }, body: payload, signal });
}
