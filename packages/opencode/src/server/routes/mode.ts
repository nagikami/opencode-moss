import { Hono } from "hono"
import { describeRoute, validator, resolver } from "hono-openapi"
import z from "zod"
import { ModeManager } from "../../mode"
import { errors } from "../error"
import { lazy } from "../../util/lazy"

export const ModeRoutes = lazy(() =>
  new Hono()
    .get(
      "/",
      describeRoute({
        summary: "Get available modes",
        description: "Get the list of all available mode names.",
        operationId: "mode.available",
        responses: {
          200: {
            description: "Available modes",
            content: {
              "application/json": {
                schema: resolver(z.array(z.string())),
              },
            },
          },
        },
      }),
      async (c) => {
        const modes = ModeManager.getAvailableModes()
        return c.json(modes)
      },
    )
    .get(
      "/current",
      describeRoute({
        summary: "Get current mode",
        description: "Get the name of the currently active mode.",
        operationId: "mode.current",
        responses: {
          200: {
            description: "Current mode",
            content: {
              "application/json": {
                schema: resolver(z.string().nullable()),
              },
            },
          },
        },
      }),
      async (c) => {
        const current = ModeManager.getCurrentMode()
        return c.json(current)
      },
    )
    .post(
      "/switch",
      describeRoute({
        summary: "Switch mode",
        description: "Switch to a different mode, unloading the current mode's MCPs and loading the new one.",
        operationId: "mode.switch",
        responses: {
          200: {
            description: "Mode switched successfully",
            content: {
              "application/json": {
                schema: resolver(z.object({ success: z.boolean(), mode: z.string().nullable() })),
              },
            },
          },
          ...errors(400),
        },
      }),
      validator(
        "json",
        z.object({
          mode: z.string(),
        }),
      ),
      async (c) => {
        const { mode } = c.req.valid("json")
        await ModeManager.switchMode(mode)
        return c.json({ success: true, mode: ModeManager.getCurrentMode() })
      },
    ),
)
