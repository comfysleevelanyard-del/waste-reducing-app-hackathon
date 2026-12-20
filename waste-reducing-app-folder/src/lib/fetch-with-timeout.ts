import { fetch as expoFetch } from "expo/fetch";

export const API_REQUEST_TIMEOUT_MS = 300_000;

export async function fetchWithTimeout(
  input: Parameters<typeof expoFetch>[0],
  init?: Parameters<typeof expoFetch>[1],
): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), API_REQUEST_TIMEOUT_MS);

  try {
    return await expoFetch(input, { ...init, signal: controller.signal });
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
