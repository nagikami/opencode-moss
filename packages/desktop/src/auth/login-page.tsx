// packages/desktop/src/auth/login-page.tsx

import { createSignal, Show, onMount, For } from "solid-js"
import { Button } from "@opencode-ai/ui/button"
import { Splash } from "@opencode-ai/ui/logo"
import { oidcAuth } from "./oidc-auth"
import { loadOIDCConfig, type OIDCProviderConfig } from "./config"
import { t } from "../i18n"

export function LoginPage() {
  const [providers, setProviders] = createSignal<OIDCProviderConfig[]>([])
  const [selectedProvider, setSelectedProvider] = createSignal<OIDCProviderConfig | null>(null)
  const [isLoading, setIsLoading] = createSignal(false)
  const [error, setError] = createSignal<string | null>(null)

  onMount(async () => {
    const config = await loadOIDCConfig()
    if (config && Object.keys(config.providers).length > 0) {
      const providerList = Object.values(config.providers)
      setProviders(providerList)

      const defaultKey = config.defaultProvider
      const defaultProvider = defaultKey
        ? config.providers[defaultKey]
        : providerList[0]
      setSelectedProvider(defaultProvider ?? null)
    }
  })

  const handleLogin = async () => {
    const provider = selectedProvider()
    if (!provider) {
      setError(t("auth.error.noProviderSelected"))
      return
    }

    setError(null)
    setIsLoading(true)

    try {
      await oidcAuth.login(provider)
    } catch (err) {
      setError(err instanceof Error ? err.message : t("auth.error.loginFailed"))
    } finally {
      setIsLoading(false)
    }
  }

  const handleProviderChange = (provider: OIDCProviderConfig) => {
    setSelectedProvider(provider)
    setError(null)
  }

  return (
    <div class="oidc-login-page">
      <div class="oidc-login-container">
        {/* Logo */}
        <div class="oidc-login-logo">
          <Splash class="h-20 w-20" />
        </div>

        {/* Title */}
        <h1 class="oidc-login-title">
          {t("auth.title")}
        </h1>
        <p class="oidc-login-subtitle">
          {t("auth.subtitle")}
        </p>

        {/* Content */}
        <div class="oidc-login-content">
          <Show
            when={providers().length > 0}
            fallback={
              <div class="oidc-login-warning">
                <div class="oidc-login-warning-icon">!</div>
                <div class="oidc-login-warning-text">
                  <p class="oidc-login-warning-title">
                    {t("auth.error.noProviders.title")}
                  </p>
                  <p class="oidc-login-warning-desc">
                    {t("auth.error.noProviders.description")}
                  </p>
                  <p class="oidc-login-warning-config">
                    <code>~/.config/opencode/oidc.json</code>
                  </p>
                </div>
              </div>
            }
          >
            {/* Provider Selector */}
            <Show when={providers().length > 1}>
              <div class="oidc-provider-select">
                <label class="oidc-provider-label">
                  {t("auth.provider.label")}
                </label>
                <select
                  class="oidc-provider-dropdown"
                  value={selectedProvider()?.name ?? ""}
                  onChange={(e) => {
                    const provider = providers().find((p) => p.name === e.currentTarget.value)
                    if (provider) handleProviderChange(provider)
                  }}
                >
                  <For each={providers()}>
                    {(provider) => (
                      <option value={provider.name}>{provider.name}</option>
                    )}
                  </For>
                </select>
              </div>
            </Show>

            {/* Provider Info */}
            <Show when={selectedProvider()}>
              <div class="oidc-provider-info">
                <span class="oidc-provider-url">{selectedProvider()?.issuer}</span>
              </div>
            </Show>

            {/* Sign In Button */}
            <Button
              variant="primary"
              size="large"
              onClick={handleLogin}
              disabled={isLoading() || !selectedProvider()}
              class="oidc-login-button"
            >
              <Show when={!isLoading()} fallback={<span class="oidc-spinner" />}>
                <Show when={selectedProvider()} fallback={t("auth.button.signIn")}>
                  {t("auth.button.signInWith", { provider: selectedProvider()?.name ?? "" })}
                </Show>
              </Show>
            </Button>

            {/* Config Link */}
            <p class="oidc-config-link">
              {t("auth.configHint")}
            </p>
          </Show>

          {/* Error Message */}
          <Show when={error()}>
            <div class="oidc-error-message">
              {error()}
            </div>
          </Show>
        </div>

        {/* Footer */}
        <div class="oidc-login-footer">
          {t("auth.footer")}
        </div>
      </div>
    </div>
  )
}
