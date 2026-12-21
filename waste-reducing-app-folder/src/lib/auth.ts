(globalThis as any).__METRO_GLOBAL_PREFIX__ = "";

import { betterAuth } from "better-auth";
import { expo } from "@better-auth/expo";
import { jwt } from "better-auth/plugins";
import { Pool } from "pg";

export const auth = betterAuth({
  database: new Pool({
    connectionString: process.env.DATABASE_URL!,
    max: 1,
    ssl: { rejectUnauthorized: false },
  }),
  baseURL: `${process.env.EXPO_PUBLIC_BETTER_AUTH_URL}`,
  trustedOrigins: [
    "wastereducingappfolder://",
    "https://tacl.expo.app",
    "https://tacl--*.expo.app",
    ...(process.env.NODE_ENV === "development"
      ? [
          "exp://", // Trust any host of the exp:// scheme
          "exp://**", // Trust all Expo URLs (wildcard matching)
          "exp://192.168.*.*:*/**", // Trust 192.168.x.x IP range with any port and path,
        ]
      : []),
  ],
  fetchOptions: {
    onError: (context: any) => {
      console.log("Error Status:", context.response.status);
      console.log("Failed URL:", context.response.url);
    },
  },
  plugins: [
    expo(),
    jwt({
      jwt: {
        expirationTime: "30m",
        definePayload: ({ user }: { user: any }) => ({
          email: user.email,
          name: user.name,
          userId: user.sub,
        }),
      },
    }),
  ],
  emailAndPassword: { enabled: true },
});
