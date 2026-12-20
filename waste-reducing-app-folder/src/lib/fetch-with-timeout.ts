export const API_REQUEST_TIMEOUT_MS = 300_000;

export async function fetchWithTimeout(
  input: string | URL,
  init?: RequestInit,
): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), API_REQUEST_TIMEOUT_MS);

  try {
    const requestInit = { ...init, signal: controller.signal };
    if (typeof window === "undefined") {
      return await globalThis.fetch(input, requestInit);
    }

    const { fetch: expoFetch } = await import("expo/fetch");
    return await expoFetch(input, requestInit);
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error(
        `Request timed out after ${API_REQUEST_TIMEOUT_MS / 1000} seconds.`,
      );
    }

    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
