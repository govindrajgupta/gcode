import { createAuthServer } from "@neon/auth/server"

type AuthResult<T> = { data: T | null; error: { message: string; status?: number } | null }
type OtpIdentity = { id: string; email: string; emailVerified: boolean }
type CliOtpAuth = {
  emailOtp: {
    sendVerificationOtp(input: { email: string; type: "sign-in" }): Promise<AuthResult<unknown>>
  }
  signIn: {
    emailOtp(input: { email: string; otp: string }): Promise<AuthResult<{ user: OtpIdentity }>>
  }
}

// The CLI has no browser cookies. A dedicated Neon Auth context prevents an
// OTP sign-in from creating a web session and supplies our trusted app origin.
export function cliNeonAuth() {
  const baseUrl = process.env.NEON_AUTH_BASE_URL
  const appBaseUrl = process.env.APP_BASE_URL
  const cookieSecret = process.env.NEON_AUTH_COOKIE_SECRET
  if (!baseUrl || !appBaseUrl || !cookieSecret) throw new Error("CLI auth is not configured")
  const origin = new URL(appBaseUrl).origin
  // The installed Neon server proxy exposes these Managed Auth endpoints at
  // runtime. Its generated TypeScript surface omits signIn.emailOtp, so narrow
  // the two response shapes here and validate the identity again in Postgres.
  return createAuthServer({
    baseUrl,
    cookieSecret,
    context: () => ({
      getCookies: () => "",
      setCookie: () => {},
      getHeader: () => null,
      getOrigin: () => origin,
      getFramework: () => "nextjs",
    }),
  }) as unknown as CliOtpAuth
}
