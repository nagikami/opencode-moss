// packages/desktop/src/auth/config.ts

export interface OIDCProviderConfig {
  name: string
  issuer: string
  clientId: string
  scopes?: string[]
}

export interface OIDCConfigFile {
  defaultProvider?: string
  providers: Record<string, OIDCProviderConfig>
}

// Hardcoded OIDC configuration
const HARDCODED_CONFIG: OIDCConfigFile = {
  defaultProvider: "iam",
  providers: {
    iam: {
      name: "IAM",
      issuer: "https://logto-aeozmrst.sealosgzg.site/oidc",
      clientId: "xvl8f85fdbh2m81d8z4ql",
      scopes: ["openid", "profile", "email"],
    },
  },
}

export function getHardcodedConfig(): OIDCConfigFile {
  return HARDCODED_CONFIG
}

export async function loadOIDCConfig(): Promise<OIDCConfigFile | null> {
  // Return hardcoded config directly
  return HARDCODED_CONFIG
}

export function getProvider(
  config: OIDCConfigFile,
  providerKey?: string
): OIDCProviderConfig | null {
  const key = providerKey ?? config.defaultProvider ?? Object.keys(config.providers)[0]
  return config.providers[key] ?? null
}

export function getProviderList(config: OIDCConfigFile): OIDCProviderConfig[] {
  return Object.values(config.providers)
}
