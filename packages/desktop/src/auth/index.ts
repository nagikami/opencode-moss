// packages/desktop/src/auth/index.ts

export { LoginPage } from "./login-page"
export { oidcAuth } from "./oidc-auth"
export { oidcStore } from "./oidc-store"
export type { OIDCConfig, OIDCTokens, OIDCUserInfo, OIDCSession } from "./oidc-store"
export type { OIDCProviderConfig, OIDCConfigFile } from "./config"
export { OIDCError, isOIDCError, getOIDCErrorMessage } from "./errors"
export type { OIDCErrorCode } from "./errors"
