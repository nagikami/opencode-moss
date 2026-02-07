// packages/desktop/src/auth/oidc-store.ts

import { Store } from "@tauri-apps/plugin-store"

const STORE_NAME = "oidc.dat"

const storePromise = Store.load(STORE_NAME).catch(() => null)

async function getStore(): Promise<Store | null> {
  return storePromise
}

export interface OIDCConfig {
  issuer: string
  clientId: string
  scopes: string[]
}

export interface OIDCTokens {
  accessToken: string
  refreshToken?: string
  idToken: string
  tokenType: string
  expiresAt: number
  scope: string
}

export interface OIDCUserInfo {
  sub?: string
  name?: string
  given_name?: string
  family_name?: string
  picture?: string
  email?: string
  email_verified?: boolean
  preferred_username?: string
  [key: string]: unknown
}

export interface OIDCSession {
  config: OIDCConfig
  tokens: OIDCTokens
  userInfo: OIDCUserInfo
  authenticatedAt: number
}

const KEYS = {
  SESSION: "session",
  CONFIG: "config",
  PKCE_CODE_VERIFIER: "pkce.codeVerifier",
  PKCE_STATE: "pkce.state",
}

export class OIDCStore {
  private store: Store | null = null

  private async ensureStore(): Promise<Store> {
    if (!this.store) {
      this.store = await getStore()
      if (!this.store) {
        throw new Error("Failed to initialize OIDC store")
      }
    }
    return this.store
  }

  async getSession(): Promise<OIDCSession | null> {
    try {
      const store = await this.ensureStore()
      const session = await store.get<OIDCSession>(KEYS.SESSION)
      return session ?? null
    } catch {
      return null
    }
  }

  async setSession(session: OIDCSession | null): Promise<void> {
    const store = await this.ensureStore()
    if (session === null) {
      await store.delete(KEYS.SESSION)
    } else {
      await store.set(KEYS.SESSION, session)
    }
  }

  async clearSession(): Promise<void> {
    await this.setSession(null)
  }

  async getConfig(): Promise<OIDCConfig | null> {
    try {
      const store = await this.ensureStore()
      const config = await store.get<OIDCConfig>(KEYS.CONFIG)
      return config ?? null
    } catch {
      return null
    }
  }

  async setConfig(config: OIDCConfig): Promise<void> {
    const store = await this.ensureStore()
    await store.set(KEYS.CONFIG, config)
  }

  async clearConfig(): Promise<void> {
    const store = await this.ensureStore()
    await store.delete(KEYS.CONFIG)
  }

  async getCodeVerifier(): Promise<string | null> {
    try {
      const store = await this.ensureStore()
      return (await store.get<string>(KEYS.PKCE_CODE_VERIFIER)) ?? null
    } catch {
      return null
    }
  }

  async setCodeVerifier(verifier: string): Promise<void> {
    const store = await this.ensureStore()
    await store.set(KEYS.PKCE_CODE_VERIFIER, verifier)
  }

  async clearCodeVerifier(): Promise<void> {
    const store = await this.ensureStore()
    await store.delete(KEYS.PKCE_CODE_VERIFIER)
  }

  async getState(): Promise<string | null> {
    try {
      const store = await this.ensureStore()
      return (await store.get<string>(KEYS.PKCE_STATE)) ?? null
    } catch {
      return null
    }
  }

  async setState(state: string): Promise<void> {
    const store = await this.ensureStore()
    await store.set(KEYS.PKCE_STATE, state)
  }

  async clearState(): Promise<void> {
    const store = await this.ensureStore()
    await store.delete(KEYS.PKCE_STATE)
  }

  async clearPKCE(): Promise<void> {
    await Promise.all([this.clearCodeVerifier(), this.clearState()])
  }

  async isAuthenticated(): Promise<boolean> {
    const session = await this.getSession()
    return session !== null
  }

  async getAccessToken(): Promise<string | null> {
    const session = await this.getSession()
    return session?.tokens?.accessToken ?? null
  }

  async isTokenExpired(): Promise<boolean> {
    const session = await this.getSession()
    if (!session?.tokens?.expiresAt) return true
    return Date.now() >= session.tokens.expiresAt * 1000
  }
}

export const oidcStore = new OIDCStore()
