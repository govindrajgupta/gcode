import { RGBA, TextAttributes } from "@opentui/core"
import { useTerminalDimensions } from "@opentui/solid"
import { For } from "solid-js"
import { brand } from "../brand"
import { useTheme } from "../context/theme"

export function Logo() {
  const theme = useTheme()
  const dimensions = useTerminalDimensions()
  const violet = RGBA.fromHex(brand.dark.violet["400"])
  const magenta = RGBA.fromHex(brand.dark.magenta["400"])
  const cyan = RGBA.fromHex(brand.dark.cyan["400"])

  return (
    <box alignItems="center">
      {dimensions().width < 48 || dimensions().height < 20 ? (
        <text fg={theme.text.action.primary.selected} attributes={TextAttributes.BOLD} selectable={false}>
          {dimensions().width < 12 ? brand.shortName : brand.name.toUpperCase()}
        </text>
      ) : (
        <For each={brand.logo.g}>
          {(line, index) => (
            <box flexDirection="row" gap={1}>
              <text fg={theme.text.action.primary.selected} attributes={TextAttributes.BOLD} selectable={false}>
                {line}
              </text>
              <text fg={violet} attributes={TextAttributes.BOLD} selectable={false}>{brand.logo.code[index()].slice(0, 8)}</text>
              <text fg={magenta} attributes={TextAttributes.BOLD} selectable={false}>{brand.logo.code[index()].slice(8, 16)}</text>
              <text fg={cyan} attributes={TextAttributes.BOLD} selectable={false}>{brand.logo.code[index()].slice(16, 24)}</text>
              <text fg={theme.text.base} attributes={TextAttributes.BOLD} selectable={false}>{brand.logo.code[index()].slice(24)}</text>
            </box>
          )}
        </For>
      )}
    </box>
  )
}
