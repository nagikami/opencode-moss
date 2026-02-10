// packages/desktop/src/auth/oidc-auth.ts

import { open } from "@tauri-apps/plugin-shell"
import { fetch as tauriFetch } from "@tauri-apps/plugin-http"
import type { OIDCProviderConfig } from "./config"
import { oidcStore, type OIDCConfig, type OIDCSession, type OIDCTokens } from "./oidc-store"
import { generateCodeChallenge, generateCodeVerifier, generateState } from "./pkce"
import { OIDCError } from "./errors"
import { withRetry, isRetryableError } from "./retry"

const REDIRECT_URI = "opencode://auth/callback"

interface TokenResponse {
  access_token: string
  refresh_token?: string
  token_type: string
  expires_in: number
  id_token: string
  scope?: string
}

export class OIDCAuth {
  private config: OIDCConfig | null = null

  async login(provider: OIDCProviderConfig): Promise<void> {
    // Ensure store is initialized before we start
    await oidcStore.ensureStoreInitialized()

    // Clear any old PKCE state from previous attempts
    await oidcStore.clearPKCE()
    await oidcStore.clearSession()

    // Generate PKCE parameters
    const codeVerifier = await generateCodeVerifier()
    const codeChallenge = await generateCodeChallenge(codeVerifier)
    const state = generateState()

    // Store PKCE state
    await oidcStore.setCodeVerifier(codeVerifier)
    await oidcStore.setState(state)

    // Verify state was saved
    const savedState = await oidcStore.getState()
    if (savedState !== state) {
      throw new Error("Failed to save PKCE state")
    }

    // Save config
    this.config = {
      issuer: provider.issuer,
      clientId: provider.clientId,
      scopes: provider.scopes ?? ["openid", "profile", "email"],
    }
    await oidcStore.setConfig(this.config)

    // Build authorization URL
    const authUrl = await this.buildAuthorizationUrl(provider, codeChallenge, state)

    // Open system browser for authentication
    await open(authUrl)
  }

  private async buildAuthorizationUrl(
    provider: OIDCProviderConfig,
    codeChallenge: string,
    state: string
  ): Promise<string> {
    const params = new URLSearchParams({
      response_type: "code",
      client_id: provider.clientId,
      redirect_uri: REDIRECT_URI,
      scope: (provider.scopes ?? ["openid", "profile", "email"]).join(" "),
      state,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
    })

    // Discover authorization endpoint from OIDC discovery document
    const discoveryUrl = `${provider.issuer}/.well-known/openid-configuration`
    let authEndpoint: string

    try {
      const response = await tauriFetch(discoveryUrl)
      if (response.ok) {
        const discovery = await response.json()
        authEndpoint = discovery.authorization_endpoint
      } else {
        // Fallback: assume standard OIDC path
        authEndpoint = `${provider.issuer}/protocol/openid-connect/auth`
      }
    } catch {
      // Fallback: assume standard OIDC path
      authEndpoint = `${provider.issuer}/protocol/openid-connect/auth`
    }

    return `${authEndpoint}?${params.toString()}`
  }

  async handleCallback(code: string, receivedState: string): Promise<OIDCSession> {
    // First ensure store is initialized
    await oidcStore.ensureStoreInitialized()

    // Verify state
    const storedState = await oidcStore.getState()
    if (!storedState || receivedState !== storedState) {
      throw new OIDCError(
        "Invalid authentication state",
        "INVALID_STATE"
      )
    }

    // Get code verifier
    const codeVerifier = await oidcStore.getCodeVerifier()
    if (!codeVerifier) {
      throw new OIDCError(
        "PKCE code verifier not found",
        "PKCE_VERIFIER_MISSING"
      )
    }

    // Get config
    const config = await oidcStore.getConfig()
    if (!config) {
      throw new OIDCError(
        "OIDC configuration not found",
        "INVALID_CONFIG"
      )
    }

    // Exchange authorization code for tokens
    const tokens = await this.exchangeCodeForTokens(code, codeVerifier, config)

    // Get user info
    const userInfo = await this.fetchUserInfo(tokens.accessToken, config)

    // Build and save session
    const session: OIDCSession = {
      config,
      tokens,
      userInfo,
      authenticatedAt: Date.now(),
    }

    await oidcStore.setSession(session)

    // Clear PKCE state
    await oidcStore.clearPKCE()

    return session
  }

  private async exchangeCodeForTokens(
    code: string,
    codeVerifier: string,
    config: OIDCConfig
  ): Promise<OIDCTokens> {
    const tokenEndpoint = await this.discoverTokenEndpoint(config.issuer)

    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT_URI,
      client_id: config.clientId,
      code_verifier: codeVerifier,
    })

    const response = await withRetry(
      async () => {
        const res = await tauriFetch(tokenEndpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Accept: "application/json",
          },
          body: body.toString(),
        })

        if (!res.ok) {
          const errorText = await res.text().catch(() => "")
          throw new OIDCError(
            `Token exchange failed: ${res.status} ${errorText}`,
            "AUTH_FAILED"
          )
        }

        return res.json() as Promise<TokenResponse>
      },
      {
        maxAttempts: 3,
        retryCondition: isRetryableError,
      }
    )

    if (!response.access_token || !response.id_token) {
      throw new OIDCError(
        "Invalid token response",
        "AUTH_FAILED"
      )
    }

    const expiresAt = Math.floor(Date.now() / 1000) + response.expires_in

    return {
      accessToken: response.access_token,
      refreshToken: response.refresh_token,
      idToken: response.id_token,
      tokenType: response.token_type,
      expiresAt,
      scope: response.scope ?? "",
    }
  }

  private async discoverTokenEndpoint(issuer: string): Promise<string> {
    const discoveryUrl = `${issuer}/.well-known/openid-configuration`

    try {
      const response = await tauriFetch(discoveryUrl)
      if (response.ok) {
        const discovery = await response.json()
        if (discovery.token_endpoint) {
          return discovery.token_endpoint
        }
      }
    } catch {
      // Fallback to standard path
    }

    return `${issuer}/protocol/openid-connect/token`
  }

  private async fetchUserInfo(
    accessToken: string,
    config: OIDCConfig
  ): Promise<Record<string, unknown>> {
    const userInfoEndpoint = await this.discoverUserInfoEndpoint(config.issuer)

    const response = await withRetry(
      async () => {
        const res = await tauriFetch(userInfoEndpoint, {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: "application/json",
          },
        })

        if (!res.ok) {
          throw new OIDCError(
            `UserInfo request failed: ${res.status}`,
            "USERINFO_FAILED"
          )
        }

        return res.json()
      },
      {
        maxAttempts: 2,
        retryCondition: isRetryableError,
      }
    )

    return response
  }

  private async discoverUserInfoEndpoint(issuer: string): Promise<string> {
    const discoveryUrl = `${issuer}/.well-known/openid-configuration`

    try {
      const response = await tauriFetch(discoveryUrl)
      if (response.ok) {
        const discovery = await response.json()
        if (discovery.userinfo_endpoint) {
          return discovery.userinfo_endpoint
        }
      }
    } catch {
      // Fallback to standard path
    }

    return `${issuer}/protocol/openid-connect/userinfo`
  }

  async refreshTokens(): Promise<OIDCTokens | null> {
    const session = await oidcStore.getSession()
    if (!session?.tokens?.refreshToken) {
      return null
    }

    const config = session.config
    const tokenEndpoint = await this.discoverTokenEndpoint(config.issuer)

    const body = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: session.tokens.refreshToken,
      client_id: config.clientId,
    })

    try {
      const response = await withRetry(
        async () => {
          const res = await tauriFetch(tokenEndpoint, {
            method: "POST",
            headers: {
              "Content-Type": "application/x-www-form-urlencoded",
              Accept: "application/json",
            },
            body: body.toString(),
          })

          if (!res.ok) {
            throw new OIDCError(
              "Token refresh failed",
              "TOKEN_REFRESH_FAILED"
            )
          }

          return res.json() as Promise<TokenResponse>
        },
        {
          maxAttempts: 2,
          retryCondition: isRetryableError,
        }
      )

      const expiresAt = Math.floor(Date.now() / 1000) + (response.expires_in ?? 3600)

      const newTokens: OIDCTokens = {
        accessToken: response.access_token,
        refreshToken: response.refresh_token ?? session.tokens.refreshToken,
        idToken: response.id_token ?? session.tokens.idToken,
        tokenType: response.token_type,
        expiresAt,
        scope: response.scope ?? session.tokens.scope,
      }

      // Update session
      session.tokens = newTokens
      await oidcStore.setSession(session)

      return newTokens
    } catch (error) {
      // Refresh failed, logout
      await this.logout()
      throw error
    }
  }

  async logout(): Promise<void> {
    await oidcStore.clearSession()
    await oidcStore.clearPKCE()
    this.config = null
  }

  async getSession(): Promise<OIDCSession | null> {
    return oidcStore.getSession()
  }

  async isAuthenticated(): Promise<boolean> {
    return oidcStore.isAuthenticated()
  }

  async ensureValidSession(): Promise<OIDCSession | null> {
    const session = await oidcStore.getSession()
    if (!session) return null

    // Check if token is expired
    if (await oidcStore.isTokenExpired()) {
      // Try to refresh
      try {
        await this.refreshTokens()
        return oidcStore.getSession()
      } catch {
        return null
      }
    }

    return session
  }
}

export const oidcAuth = new OIDCAuth()
