"use server";

import { auth } from "./auth";
import * as jose from "jose";
import { fetchWithTimeout } from "./fetch-with-timeout";

export type Conversation = {
  id: string;
  conversationId: string | null;
  image: string;
  messages: { id: string; message: string; role: string }[];
  prediction: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isConversation(value: unknown): value is Conversation {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    (typeof value.conversationId === "string" || value.conversationId === null) &&
    typeof value.image === "string" &&
    typeof value.prediction === "string" &&
    Array.isArray(value.messages) &&
    value.messages.every(
      (message) =>
        isRecord(message) &&
        typeof message.id === "string" &&
        typeof message.message === "string" &&
        typeof message.role === "string",
    )
  );
}

async function readJsonResponse(response: Response) {
  const body = await response.text();
  let data: unknown;

  try {
    data = JSON.parse(body);
  } catch {
    if (!response.ok) {
      throw new Error(`Backend request failed (HTTP ${response.status}).`);
    }

    throw new Error(
      `Backend returned an invalid response (HTTP ${response.status}).`,
    );
  }

  if (!response.ok) {
    const errorData = isRecord(data) ? data : {};
    const message = [errorData.error, errorData.detail, errorData.message].find(
      (value): value is string => typeof value === "string",
    );

    throw new Error(message ?? `Backend request failed (HTTP ${response.status}).`);
  }

  return data;
}

export async function createUserIdJWT(cookie: string) {
  const cleanCookie = cookie?.replace(/^;\s*/, "").trim();

  const session = await auth.api.getSession({
    headers: new Headers({ cookie: cleanCookie }),
  });

  const userId = session?.user?.id;
  const email = session?.user?.email;

  const jwt = new jose.SignJWT({ userId, email })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("15m")
    .sign(new TextEncoder().encode(process.env.JWT_SECRET));

  return await jwt;
}

export async function createConversationRequest(
  cookie: string,
  formData: FormData,
): Promise<string> {
  const userJWT = await createUserIdJWT(cookie);
  const response = await fetchWithTimeout(
    `${process.env.EXPO_PUBLIC_API_URL}/conversation/create/`,
    {
      method: "POST",
      headers: { UserJWT: userJWT },
      body: formData,
    },
  );
  const result: { id?: unknown; error?: unknown; detail?: unknown } =
    await response.json();

  if (!response.ok) {
    const message =
      typeof result.error === "string"
        ? result.error
        : typeof result.detail === "string"
          ? result.detail
          : "Could not create your project.";
    throw new Error(message);
  }
  if (typeof result.id !== "string") {
    throw new Error("The server did not return a project ID.");
  }

  return result.id;
}

export async function continueConversationRequest(
  cookie: string,
  conversationId: string,
  content: string,
) {
  const cleanCookie = cookie?.replace(/^;\s*/, "").trim();

  const session = await auth.api.getSession({
    headers: new Headers({ cookie: cleanCookie }),
  });

  const userId = session?.user?.id;
  const jwt = new jose.SignJWT({ userId, conversationId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("15m")
    .sign(new TextEncoder().encode(process.env.JWT_SECRET));

  const response = await fetchWithTimeout(
    `${process.env.EXPO_PUBLIC_API_URL}/conversation/continue/`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Jwt-Id": await jwt,
      },
      body: JSON.stringify({ role: "user", content }),
    },
  );

  return readJsonResponse(response);
}

export async function getConversations(cookie: string, id: string) {
  if (!id) {
    throw new Error("Missing project id");
  }

  const cleanCookie = cookie?.replace(/^;\s*/, "").trim();

  const session = await auth.api.getSession({
    headers: new Headers({ cookie: cleanCookie }),
  });

  const userId = session?.user?.id;
  const email = session?.user?.email;

  const jwt = new jose.SignJWT({ userId, email })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("15m")
    .sign(new TextEncoder().encode(process.env.JWT_SECRET));

  const response = await fetchWithTimeout(
    `${process.env.EXPO_PUBLIC_API_URL}/cnn/id/`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        UserJWT: await jwt,
      },
      body: JSON.stringify({ id }),
    },
  );

  const data = await readJsonResponse(response);
  if (!isConversation(data)) {
    throw new Error("Backend returned an invalid conversation.");
  }

  return data;
}
