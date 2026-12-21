(globalThis as any).__METRO_GLOBAL_PREFIX__ = "";
import { betterAuth } from "better-auth";
import { expo } from "@better-auth/expo";
import { jwt } from "better-auth/plugins";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { getDb, schema } from "./db";

const db = getDb();

export const auth = betterAuth({
  database: drizzleAdapter(db, { provider: "pg", schema }),
  secret: process.env.BETTER_AUTH_SECRET,
  baseURL: process.env.BETTER_AUTH_URL,
  trustedOrigins: [
    "wastereducingappfolder://",
    "https://tacl.expo.app",
    "https://tacl--*.expo.app",
    "exp://", // Trust any host of the exp:// scheme
    "exp://**", // Trust all Expo URLs (wildcard matching)
    "exp://192.168.*.*:*/**", // Trust 192.168.x.x IP range with any port and path,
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
          userId: user.id,
        }),
      },
    }),
  ],
  emailAndPassword: { enabled: true },
});
