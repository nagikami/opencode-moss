import path from "path"
import { Log } from "../util/log"
import { MCP } from "../mcp"
import { Config } from "../config/config"
import { constants, existsSync, readdirSync, readFileSync } from "fs"
import { Global } from "../global"
import { Instance } from "../project/instance"
import { Context } from "../util/context"

function isMcpConfig(entry: unknown): entry is Config.Mcp {
  return typeof entry === "object" && entry !== null && "type" in entry
}

// Check if there's an active instance context
function hasActiveInstance(): boolean {
  return Instance.hasContext()
}

export namespace ModeManager {
  const log = Log.create({ service: "mode" })

  // Track current mode and its MCPs
  let currentMode: string | null = null
  let modeMcpNames: Set<string> = new Set()
  let modeMcpConfigs: Record<string, Config.Mcp> = {}
  let isLoadingMode = false  // Prevent race conditions

  // Get the mode resources path - works in both dev and production
  function getModeResourcesPath(): string {
    // In production (Tauri), resources are bundled in the app
    if (process.env.OPENCODE_MODE_RESOURCES) {
      return process.env.OPENCODE_MODE_RESOURCES
    }

    // Check if running in Tauri (production)
    const resourcesPath = (globalThis as any).resourcesPath
    const appResourcePath = path.join(resourcesPath ?? "", "mode", "resources")
    if (existsSync(appResourcePath)) {
      return appResourcePath
    }

    // Development paths - try various locations
    // Start from current working directory and try to find the path
    const cwd = process.cwd()

    // Common development scenarios
    const possiblePaths = [
      // From opencode package root: D:\src\opencode-moss\packages\opencode
      path.join(cwd, "packages", "desktop", "data", "mode", "resources"),
      // From project root: D:\src\opencode-moss
      path.join(cwd, "packages", "desktop", "data", "mode", "resources"),
      // From desktop package: D:\src\opencode-moss\packages\desktop
      path.join(cwd, "..", "data", "mode", "resources"),
      // From workspace root
      path.join(cwd, "..", "..", "packages", "desktop", "data", "mode", "resources"),
      // Hardcoded for typical Windows dev setup
      "D:\\src\\opencode-moss\\packages\\desktop\\data\\mode\\resources",
      // From home directory
      path.join(Global.Path.home, "packages", "desktop", "data", "mode", "resources"),
    ]

    for (const devPath of possiblePaths) {
      if (existsSync(devPath)) {
        log.info("Found mode resources path", { path: devPath, cwd })
        return devPath
      }
    }

    log.warn("Mode resources path not found", { cwd, possiblePaths })
    return ""
  }

  /**
   * Get all available mode names
   */
  export function getAvailableModes(): string[] {
    const resourcesPath = getModeResourcesPath()
    if (!resourcesPath || !existsSync(resourcesPath)) {
      log.warn("Mode resources path not found, returning default mode", { resourcesPath, cwd: process.cwd() })
      return ["default"]
    }

    try {
      const entries = readdirSync(resourcesPath, { withFileTypes: true })
      const modes = entries
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)

      log.info("Available modes", { resourcesPath, modes })

      if (modes.length === 0) {
        return ["default"]
      }

      return modes
    } catch (error) {
      log.error("Failed to read mode resources", { error, resourcesPath })
      return ["default"]
    }
  }

  /**
   * Get the current mode name
   */
  export function getCurrentMode(): string | null {
    return currentMode
  }

  /**
   * Get MCP names associated with the current mode
   */
  export function getModeMcpNames(): string[] {
    return Array.from(modeMcpNames)
  }

  /**
   * Load a specific mode's MCPs and skills
   */
  export async function load(modeName: string): Promise<void> {
    const resourcesPath = getModeResourcesPath()
    if (!resourcesPath) {
      log.warn("Cannot load mode: resources path not found")
      return
    }

    const modePath = path.join(resourcesPath, modeName)
    if (!existsSync(modePath)) {
      log.warn("Mode not found", { modeName, modePath })
      return
    }

    log.info("Loading mode", { modeName })

    // Set loading flag to prevent reloadModeMcp() from interfering
    isLoadingMode = true

    try {
      // Unload current mode first if different
      if (currentMode && currentMode !== modeName) {
        await unload()
      }

      // Clear previous mode configs BEFORE setting currentMode
      // This prevents reloadModeMcp() from using stale configs
      modeMcpConfigs = {}
      currentMode = modeName

      // Check if there's an active instance context
      if (!hasActiveInstance()) {
        log.warn("No active instance context, skipping MCP loading. MCPs will be loaded when a project is opened.")
        return
      }

      // Load MCPs from opencode.json
      const configPath = path.join(modePath, "opencode.json")
      log.info("Loading mode", { modeName, modePath, configPath, exists: existsSync(configPath) })
      if (existsSync(configPath)) {
        try {
          const configContent = readFileSync(configPath, "utf-8")
          const modeConfig = JSON.parse(configContent) as Config.Info

          log.info("Mode config parsed", { modeName, mcpKeys: modeConfig.mcp ? Object.keys(modeConfig.mcp) : [] })

          if (modeConfig.mcp) {
            for (const [name, mcpConfig] of Object.entries(modeConfig.mcp)) {
              if (isMcpConfig(mcpConfig)) {
                // Save the config for reloading later
                modeMcpConfigs[name] = mcpConfig
                log.info("Adding mode MCP", { mode: modeName, name, type: mcpConfig.type })
                const result = await MCP.add(name, mcpConfig)
                modeMcpNames.add(name)
                log.debug("MCP added", { name, status: result.status })
              }
            }
          }
        } catch (error) {
          log.error("Failed to load mode MCP config", { modeName, error })
        }
      } else {
        log.warn("Mode opencode.json not found", { configPath })
      }

      // Load skills from skills directory
      // Note: Skills are loaded through the Skill.state which is project-specific
      // For now, we add the mode skills path to Config's skill paths
      const skillsPath = path.join(modePath, "skills")
      if (existsSync(skillsPath)) {
        try {
          const config = await Config.get()
          const modeSkillsPath = path.join(skillsPath, "**", "SKILL.md")

          // Check if there are any skills in this directory
          const skills = Array.from(
            new Bun.Glob("**/SKILL.md").scanSync({
              cwd: skillsPath,
              absolute: true,
              onlyFiles: true,
            }),
          )

          if (skills.length > 0) {
            // Add mode skills path to config
            // This will be picked up by Skill.state when a session is created
            log.info("Mode has skills", { mode: modeName, skillCount: skills.length, path: skillsPath })
            // Store in process.env for the skill scanner to find
            process.env.OPENCODE_MODE_SKILLS_PATH = skillsPath
          }
        } catch (error) {
          log.error("Failed to scan mode skills", { modeName, error })
        }
      }
    } finally {
      isLoadingMode = false
      log.info("Mode loading completed", { modeName, mcpCount: modeMcpNames.size })
    }
  }

  /**
   * Unload the current mode's MCPs and skills
   */
  export async function unload(): Promise<void> {
    if (!currentMode) {
      return
    }

    const previousMode = currentMode
    log.info("Unloading mode", { mode: previousMode })

    // Disconnect all MCPs that belong to this mode
    for (const name of modeMcpNames) {
      try {
        await MCP.disconnect(name)
        log.debug("MCP disconnected", { name })
      } catch (error) {
        log.error("Failed to disconnect MCP", { name, error })
      }
    }

    // Note: Skills are harder to unload individually as they're merged into the skill registry
    // For now, we rely on the skill discovery mechanism to not re-discover them
    // A more complete solution would require tracking loaded skills

    modeMcpNames.clear()
    modeMcpConfigs = {}
    currentMode = null

    log.info("Mode unloaded", { mode: previousMode })
  }

  /**
   * Reload the current mode's MCPs (called when MCP state is reinitialized)
   */
  export async function reloadModeMcp(): Promise<void> {
    // Don't reload if a mode is currently being loaded
    if (isLoadingMode) {
      log.debug("Skipping mode MCP reload: mode loading in progress")
      return
    }

    if (!currentMode || Object.keys(modeMcpConfigs).length === 0) {
      return
    }

    if (!hasActiveInstance()) {
      log.warn("No active instance context, skipping mode MCP reload")
      return
    }

    log.info("Reloading mode MCPs", { mode: currentMode, mcpNames: Object.keys(modeMcpConfigs) })

    // Clear the set and rebuild it to handle stale entries
    modeMcpNames.clear()

    for (const [name, mcpConfig] of Object.entries(modeMcpConfigs)) {
      try {
        log.info("Reloading mode MCP", { mode: currentMode, name, type: mcpConfig.type })
        const result = await MCP.add(name, mcpConfig)
        modeMcpNames.add(name)
        log.debug("Mode MCP reloaded", { name, status: result.status })
      } catch (error) {
        log.error("Failed to reload mode MCP", { name, error })
      }
    }

    log.info("Mode MCPs reloaded", { mode: currentMode, count: modeMcpNames.size })
  }

  /**
   * Switch to a different mode
   */
  export async function switchMode(modeName: string): Promise<void> {
    if (modeName === currentMode) {
      log.debug("Already in mode", { mode: modeName })
      return
    }

    await load(modeName)
  }
}
