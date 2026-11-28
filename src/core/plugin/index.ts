export * from "./types"
export * from "./PluginRegistry"
export * from "./PluginContext"
export * from "./Slot"

export const definePlugin = (definition: import("./types").PluginDefinition) => definition
