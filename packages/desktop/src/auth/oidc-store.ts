// packages/desktop/src/auth/oidc-store.ts

import { Store } from "@tauri-apps/plugin-store"

const STORE_NAME = "oidc.dat"

// Single store promise to ensure consistent initialization
let storePromise: Promise<Store> | null = null

async function getStore(): Promise<Store> {
  if (!storePromise) {
    storePromise = Store.load(STORE_NAME).catch(async (error) => {
      // Return a memory-only store as fallback
      const memoryStore = new Map<string, unknown>()
      return {
        get: async <T>(key: string): Promise<T | undefined> => memoryStore.get(key) as T | undefined,
        set: async (key: string, value: unknown): Promise<void> => { memoryStore.set(key, value) },
        delete: async (key: string): Promise<void> => { memoryStore.delete(key) },
        clear: async (): Promise<void> => { memoryStore.clear() },
        keys: async (): Promise<string[]> => Array.from(memoryStore.keys()),
        length: async (): Promise<number> => memoryStore.size,
        has: async (key: string): Promise<boolean> => memoryStore.has(key),
        entries: async (): Promise<[string, unknown][]> => Array.from(memoryStore.entries()),
      } as unknown as Store
    })
  }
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

  // Ensure store is initialized before any operations
  async ensureStoreInitialized(): Promise<void> {
    this.store = await getStore()
  }

  private async ensureStore(): Promise<Store> {
    if (!this.store) {
      this.store = await getStore()
    }
    return this.store
  }

  async getSession(): Promise<OIDCSession | null> {
    try {
      const store = await this.ensureStore()
      const session = await store.get<OIDCSession>(KEYS.SESSION)
      return session ?? null
    } catch (error) {
      console.error("[OIDC-Store] Failed to get session:", error)
      return null
    }
  }

  async setSession(session: OIDCSession | null): Promise<void> {
    try {
      const store = await this.ensureStore()
      if (session === null) {
        await store.delete(KEYS.SESSION)
      } else {
        await store.set(KEYS.SESSION, session)
      }
    } catch (error) {
      console.error("[OIDC-Store] Failed to set session:", error)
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
    } catch (error) {
      console.error("[OIDC-Store] Failed to get config:", error)
      return null
    }
  }

  async setConfig(config: OIDCConfig): Promise<void> {
    try {
      const store = await this.ensureStore()
      await store.set(KEYS.CONFIG, config)
    } catch (error) {
      console.error("[OIDC-Store] Failed to set config:", error)
    }
  }

  async clearConfig(): Promise<void> {
    try {
      const store = await this.ensureStore()
      await store.delete(KEYS.CONFIG)
    } catch (error) {
      console.error("[OIDC-Store] Failed to clear config:", error)
    }
  }

  async getCodeVerifier(): Promise<string | null> {
    try {
      const store = await this.ensureStore()
      return (await store.get<string>(KEYS.PKCE_CODE_VERIFIER)) ?? null
    } catch (error) {
      console.error("[OIDC-Store] Failed to get code verifier:", error)
      return null
    }
  }

  async setCodeVerifier(verifier: string): Promise<void> {
    try {
      const store = await this.ensureStore()
      await store.set(KEYS.PKCE_CODE_VERIFIER, verifier)
    } catch (error) {
      console.error("[OIDC-Store] Failed to set code verifier:", error)
    }
  }

  async clearCodeVerifier(): Promise<void> {
    try {
      const store = await this.ensureStore()
      await store.delete(KEYS.PKCE_CODE_VERIFIER)
    } catch (error) {
      console.error("[OIDC-Store] Failed to clear code verifier:", error)
    }
  }

  async getState(): Promise<string | null> {
    try {
      const store = await this.ensureStore()
      return (await store.get<string>(KEYS.PKCE_STATE)) ?? null
    } catch (error) {
      console.error("[OIDC-Store] Failed to get state:", error)
      return null
    }
  }

  async setState(state: string): Promise<void> {
    try {
      const store = await this.ensureStore()
      await store.set(KEYS.PKCE_STATE, state)
    } catch (error) {
      console.error("[OIDC-Store] Failed to set state:", error)
    }
  }

  async clearState(): Promise<void> {
    try {
      const store = await this.ensureStore()
      await store.delete(KEYS.PKCE_STATE)
    } catch (error) {
      console.error("[OIDC-Store] Failed to clear state:", error)
    }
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
