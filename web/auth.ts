import NextAuth from "next-auth";
import Google from "next-auth/providers/google";

/** Sign-in turns on once the Google keys are set in Vercel. */
export const authEnabled = Boolean(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET);

// Optional: comma-separated emails allowed to sign in. Empty means any Google account.
const allowed = (process.env.ALLOWED_EMAILS ?? "")
  .split(",")
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);

export const {
  handlers: { GET, POST },
  auth,
  signIn,
  signOut,
} = NextAuth({
  providers: [Google],
  session: { strategy: "jwt" },
  trustHost: true,
  pages: { signIn: "/", error: "/" },
  callbacks: {
    signIn({ user }) {
      if (!allowed.length) return true;
      return Boolean(user.email && allowed.includes(user.email.toLowerCase()));
    },
  },
});
