import { createUserIdJWT } from "./functions";
import { fetchWithTimeout } from "./fetch-with-timeout";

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
  onProjectId?: (projectId: string) => void,
): boolean {
  const data = event
    .split(/\r?\n/)
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trimStart())
    .join("\n");

  if (!data) return false;
  if (data === "[DONE]") return true;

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

  if (typeof payload.projectId === "string") {
    onProjectId?.(payload.projectId);
  }
  if (typeof payload.content === "string") {
    onChunk(payload.content);
  } else if (typeof payload.projectId !== "string") {
    throw new Error("The server sent an invalid conversation event.");
  }

  return false;
}

async function consumeStream(
  response: Response,
  onChunk: (content: string) => void,
  onProjectId?: (projectId: string) => void,
): Promise<void> {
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
        isComplete = dispatchServerSentEvent(event, onChunk, onProjectId);
        if (isComplete) break;
        separator = buffer.indexOf("\n\n");
      }
    }

    if (!isComplete && buffer.trim()) {
      isComplete = dispatchServerSentEvent(buffer, onChunk, onProjectId);
    }
    if (!isComplete) {
      throw new Error("The conversation stream ended before completion.");
    }
  } finally {
    reader.releaseLock();
  }
}

export async function createConversationRequest(
  cookie: string,
  formData: FormData,
  onChunk: (content: string) => void,
): Promise<string> {
  const userJwt = await createUserIdJWT(cookie);
  const response = await fetchWithTimeout(getApiUrl("/conversation/create/"), {
    method: "POST",
    headers: {
      Accept: "text/event-stream",
      UserJWT: userJwt,
    },
    body: formData,
  });

  let projectId: string | undefined;
  await consumeStream(response, onChunk, (id) => {
    projectId = id;
  });
  if (!projectId) {
    throw new Error("The server did not return a project ID.");
  }
  return projectId;
}

export async function continueConversationRequest(
  cookie: string,
  conversationId: string,
  content: string,
  onChunk: (content: string) => void,
): Promise<void> {
  const userJwt = await createUserIdJWT(cookie, conversationId);
  const response = await fetchWithTimeout(getApiUrl("/conversation/continue/"), {
    method: "POST",
    headers: {
      Accept: "text/event-stream",
      "Content-Type": "application/json",
      "X-Jwt-Id": userJwt,
    },
    body: JSON.stringify({ role: "user", content }),
  });

  await consumeStream(response, onChunk);
}
