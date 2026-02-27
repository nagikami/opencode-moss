import path from "path"
import { Log } from "../util/log"
import { MCP } from "../mcp"
import { Config } from "../config/config"
import { constants, existsSync, readdirSync, readFileSync } from "fs"
import { Global } from "../global"

function isMcpConfig(entry: unknown): entry is Config.Mcp {
  return typeof entry === "object" && entry !== null && "type" in entry
}

export namespace ModeManager {
  const log = Log.create({ service: "mode" })

  // Track current mode and its MCPs
  let currentMode: string | null = null
  let modeMcpNames: Set<string> = new Set()

  // Get the mode resources path - works in both dev and production
  function getModeResourcesPath(): string {
    // In production (Tauri), resources are bundled in the app
    // In development, we use the desktop/data path
    if (process.env.OPENCODE_MODE_RESOURCES) {
      return process.env.OPENCODE_MODE_RESOURCES
    }

    // Check if running in Tauri (production)
    // process.resourcesPath is a Tauri-specific global
    const resourcesPath = (globalThis as any).resourcesPath
    const appResourcePath = path.join(resourcesPath ?? "", "mode", "resources")
    if (existsSync(appResourcePath)) {
      return appResourcePath
    }

    // Fallback to development path
    const devPath = path.join(Global.Path.home, "packages", "desktop", "data", "mode", "resources")
    if (existsSync(devPath)) {
      return devPath
    }

    // Even more fallback - relative to working directory
    const relativePath = path.join(process.cwd(), "packages", "desktop", "data", "mode", "resources")
    if (existsSync(relativePath)) {
      return relativePath
    }

    log.warn("Mode resources path not found")
    return ""
  }

  /**
   * Get all available mode names
   */
  export function getAvailableModes(): string[] {
    const resourcesPath = getModeResourcesPath()
    if (!resourcesPath || !existsSync(resourcesPath)) {
      log.debug("Mode resources path not found, returning default mode")
      return ["default"]
    }

    try {
      const entries = readdirSync(resourcesPath, { withFileTypes: true })
      const modes = entries
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)

      if (modes.length === 0) {
        return ["default"]
      }

      return modes
    } catch (error) {
      log.error("Failed to read mode resources", { error })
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

    // Unload current mode first if different
    if (currentMode && currentMode !== modeName) {
      await unload()
    }

    currentMode = modeName

    // Load MCPs from opencode.json
    const configPath = path.join(modePath, "opencode.json")
    if (existsSync(configPath)) {
      try {
        const configContent = readFileSync(configPath, "utf-8")
        const modeConfig = JSON.parse(configContent) as Config.Info

        if (modeConfig.mcp) {
          for (const [name, mcpConfig] of Object.entries(modeConfig.mcp)) {
            if (isMcpConfig(mcpConfig)) {
              log.info("Adding mode MCP", { mode: modeName, name })
              const result = await MCP.add(name, mcpConfig)
              modeMcpNames.add(name)
              log.debug("MCP added", { name, status: result.status })
            }
          }
        }
      } catch (error) {
        log.error("Failed to load mode MCP config", { modeName, error })
      }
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

    log.info("Mode loaded", { modeName, mcpCount: modeMcpNames.size })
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
    currentMode = null

    log.info("Mode unloaded", { mode: previousMode })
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
