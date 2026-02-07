// packages/desktop/src/auth/errors.ts

export class OIDCError extends Error {
  constructor(
    message: string,
    public code: OIDCErrorCode,
    public details?: Record<string, unknown>
  ) {
    super(message)
    this.name = "OIDCError"
  }
}

export type OIDCErrorCode =
  | "INVALID_CONFIG"
  | "NETWORK_ERROR"
  | "AUTH_FAILED"
  | "TOKEN_EXPIRED"
  | "TOKEN_REFRESH_FAILED"
  | "INVALID_STATE"
  | "PKCE_VERIFIER_MISSING"
  | "USERINFO_FAILED"
  | "PROVIDER_UNAVAILABLE"
  | "CANCELLED"

export function isOIDCError(error: unknown): error is OIDCError {
  return error instanceof OIDCError
}

export function getOIDCErrorMessage(code: OIDCErrorCode): string {
  const messages: Record<OIDCErrorCode, string> = {
    INVALID_CONFIG: "Invalid OIDC configuration",
    NETWORK_ERROR: "Network error occurred",
    AUTH_FAILED: "Authentication failed",
    TOKEN_EXPIRED: "Session has expired",
    TOKEN_REFRESH_FAILED: "Failed to refresh session",
    INVALID_STATE: "Invalid authentication state",
    PKCE_VERIFIER_MISSING: "Authentication state missing",
    USERINFO_FAILED: "Failed to get user information",
    PROVIDER_UNAVAILABLE: "Identity provider is unavailable",
    CANCELLED: "Authentication was cancelled",
  }
  return messages[code] ?? "Unknown error"
}
