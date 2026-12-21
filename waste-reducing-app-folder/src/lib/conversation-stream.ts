import { Platform } from "react-native";
import { createUserIdJWT } from "./functions";
import { API_REQUEST_TIMEOUT_MS } from "./fetch-with-timeout";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function getApiUrl(path: string): string {
  const apiUrl = process.env.EXPO_PUBLIC_API_URL;
  if (!apiUrl) {
    throw new Error("Conversation service is not configured.");
  }
  return `${apiUrl.replace(/\/+$/, "")}${path}`;
}

async function fetchStreamingResponse(
  input: string,
  init: RequestInit,
): Promise<Response> {
  if (Platform.OS === "web") {
    return globalThis.fetch(input, init);
  }

  try {
    const { fetch } = await import("expo/fetch");
    return await fetch(input, init);
  } catch (error) {
    if (error instanceof Error && error.message.includes("ExpoFetchModule")) {
      throw new Error(
        "Expo streaming is unavailable in this app build. Rebuild the development client and try again.",
      );
    }
    throw error;
  }
}

async function throwRequestError(response: Response): Promise<never> {
  const body = await response.text();
  let data: unknown;

  try {
    data = JSON.parse(body);
  } catch {
    throw new Error(`Conversation request failed (HTTP ${response.status}).`);
  }

  if (isRecord(data)) {
    const message = [data.error, data.detail, data.message].find(
      (value): value is string => typeof value === "string",
    );
    if (message) throw new Error(message);
  }

  throw new Error(`Conversation request failed (HTTP ${response.status}).`);
}

function dispatchServerSentEvent(
  event: string,
  onChunk: (content: string) => void,
): { complete: boolean; projectId?: string } {
  const data = event
    .split(/\r?\n/)
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trimStart())
    .join("\n");

  if (!data) return { complete: false };
  if (data === "[DONE]") return { complete: true };

  let payload: unknown;
  try {
    payload = JSON.parse(data);
  } catch {
    throw new Error("The server sent an invalid conversation event.");
  }

  if (!isRecord(payload)) {
    throw new Error("The server sent an invalid conversation event.");
  }
  if (typeof payload.error === "string") {
    throw new Error(payload.error);
  }
  if (typeof payload.content === "string") {
    onChunk(payload.content);
  }
  if (typeof payload.projectId === "string") {
    return { complete: false, projectId: payload.projectId };
  }
  if (typeof payload.content !== "string") {
    throw new Error("The server sent an invalid conversation event.");
  }

  return { complete: false };
}

async function consumeStream(
  response: Response,
  onChunk: (content: string) => void,
): Promise<string | undefined> {
  if (!response.ok) {
    await throwRequestError(response);
  }
  if (!response.headers.get("content-type")?.includes("text/event-stream")) {
    throw new Error("The backend did not return a streaming response.");
  }
  if (!response.body) {
    throw new Error("Streaming responses are not supported on this device.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let isComplete = false;
  let projectId: string | undefined;

  try {
    while (!isComplete) {
      const { done, value } = await reader.read();
      if (done) {
        buffer += decoder.decode();
        break;
      }

      buffer += decoder.decode(value, { stream: true });
      buffer = buffer.replace(/\r\n/g, "\n");

      let separator = buffer.indexOf("\n\n");
      while (separator !== -1) {
        const event = buffer.slice(0, separator);
        buffer = buffer.slice(separator + 2);
        const result = dispatchServerSentEvent(event, onChunk);
        isComplete = result.complete;
        projectId = result.projectId ?? projectId;
        if (isComplete) break;
        separator = buffer.indexOf("\n\n");
      }
    }

    if (!isComplete && buffer.trim()) {
      const result = dispatchServerSentEvent(buffer, onChunk);
      isComplete = result.complete;
      projectId = result.projectId ?? projectId;
    }
    if (!isComplete) {
      throw new Error("The conversation stream ended before completion.");
    }
  } finally {
    reader.releaseLock();
  }

  return projectId;
}

async function requestStream(
  path: string,
  init: RequestInit,
  onChunk: (content: string) => void,
): Promise<string | undefined> {
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    API_REQUEST_TIMEOUT_MS,
  );

  try {
    const response = await fetchStreamingResponse(getApiUrl(path), {
      ...init,
      signal: controller.signal,
    });
    return await consumeStream(response, onChunk);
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

export async function createConversationStream(
  cookie: string,
  formData: FormData,
  onChunk: (content: string) => void,
): Promise<string> {
  const userJwt = await createUserIdJWT(cookie);
  const projectId = await requestStream(
    "/conversation/create/",
    {
      method: "POST",
      headers: {
        Accept: "text/event-stream",
        UserJWT: userJwt,
      },
      body: formData,
    },
    onChunk,
  );

  if (!projectId) {
    throw new Error("The server did not return a project ID.");
  }
  return projectId;
}

export async function continueConversationStream(
  cookie: string,
  conversationId: string,
  content: string,
  onChunk: (content: string) => void,
): Promise<void> {
  const userJwt = await createUserIdJWT(cookie, conversationId);
  await requestStream(
    "/conversation/continue/",
    {
      method: "POST",
      headers: {
        Accept: "text/event-stream",
        "Content-Type": "application/json",
        "X-Jwt-Id": userJwt,
      },
      body: JSON.stringify({ role: "user", content }),
    },
    onChunk,
  );
}
