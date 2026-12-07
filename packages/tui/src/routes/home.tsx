import { Prompt, type PromptRef } from "../component/prompt"
import { createEffect, createMemo, createSignal, onCleanup, onMount, Show, untrack } from "solid-js"
import { Logo } from "../component/logo"
import { useArgs } from "../context/args"
import { useRouteData } from "../context/route"
import { usePromptRef } from "../context/prompt"
import { useLocal } from "../context/local"
import { useEditorContext } from "../context/editor"
import { useData } from "../context/data"
import { useLocation } from "../context/location"
import { FormPrompt } from "./session/form"
import { Slot } from "../plugin/render"
import { useTerminalDimensions } from "@opentui/solid"
import { useTheme } from "../context/theme"
import { useUpdateNotification } from "../context/update-notification"
import { useExit } from "../context/exit"
import { FadeInText } from "../component/fade-in-text"
import { brand } from "../brand"
import { useConfig } from "../config"
import { tint } from "../theme/color"
import { RGBA } from "@opentui/core"

const neon = {
  cyan: RGBA.fromHex(brand.dark.cyan["400"]),
  violet: RGBA.fromHex(brand.dark.violet["400"]),
  magenta: RGBA.fromHex(brand.dark.magenta["400"]),
}

const placeholder = {
  normal: ["Fix a TODO in the codebase", "What is the tech stack of this project?", "Fix broken tests"],
  shell: ["ls -la", "git status", "pwd"],
}

export function Home() {
  const route = useRouteData("home")
  const promptRef = usePromptRef()
  const [ref, setRef] = createSignal<PromptRef | undefined>()
  const [startup, setStartup] = createSignal<string>()
  const args = useArgs()
  const local = useLocal()
  const editor = useEditorContext()
  const data = useData()
  const location = useLocation()
  const dimensions = useTerminalDimensions()
  const theme = useTheme()
  const [logoWidth, setLogoWidth] = createSignal(0)
  const wide = () => dimensions().width >= 120 && dimensions().height >= 28
  // Global MCP elicitations can arrive without a session route, so keep them reachable from Home.
  const currentLocation = () => route.location ?? data.location.default()
  const forms = createMemo(() => data.session.form.list("global", currentLocation()) ?? [])
  let sent = false

  // Track only the route location and (when absent) the default location; location.set
  // reads other signals internally and tracking them would re-assert the route location
  // after the user overrides it with /cd. Copy the fields: navigating Home to Home reconciles
  // the route's location object in place, so tracking the object alone misses the change.
  createEffect(() => {
    const target = { ...currentLocation() }
    untrack(() => location.set(target))
  })

  onMount(() => {
    editor.clearSelection()
  })

  const bind = (r: PromptRef | undefined) => {
    setRef(r)
    promptRef.set(r)
    if (!r || route.prompt) return
    const text = args.takePrompt()
    if (!text) return
    r.set({ text, files: [], agents: [], pasted: [] })
    setStartup(text)
  }

  createEffect(() => {
    const composer = ref()
    const prompt = route.prompt
    if (!composer || prompt?.text === undefined) return
    untrack(() => composer.set(prompt))
  })

  // Wait for everything submit needs before auto-submitting --prompt; it runs once.
  createEffect(() => {
    const r = ref()
    const text = startup()
    if (sent) return
    if (!r || !text) return
    if (!local.model.ready || !local.model.catalogReady) return
    if (!local.agent.current() || !local.model.current()) return
    if (r.current.text !== text) return
    sent = true
    r.submit()
  })

  return (
    <>
      <box
        flexGrow={1}
        alignItems="center"
        position="relative"
        paddingLeft={dimensions().width < 44 ? 1 : 2}
        paddingRight={dimensions().width < 44 ? 1 : 2}
      >
        <HomeBackdrop />
        <box flexGrow={1} minHeight={0} />
        <box height={wide() ? 1 : 3} minHeight={0} flexShrink={1} />
        <Show
          when={wide()}
          fallback={
            <>
              <Show when={dimensions().width >= 36 && dimensions().height >= 20}>
                <text fg={neon.violet} selectable={false}>◈  GCODE  //  COMMAND DECK  ◈</text>
                <box height={1} flexShrink={0} />
              </Show>
              <box flexShrink={0} onSizeChange={function () { setLogoWidth(this.width) }}><Logo /></box>
              <box height={1} flexShrink={0} />
              <Show when={dimensions().width >= 36 && dimensions().height >= 20}>
                <text fg={neon.cyan} selectable={false}>{brand.tagline}</text>
                <box height={1} flexShrink={0} />
              </Show>
            </>
          }
        >
          <box width="100%" maxWidth={112} flexDirection="row" justifyContent="space-between" flexShrink={0}>
            <box flexDirection="column" alignItems="flex-start" flexShrink={0}>
              <text fg={neon.violet} selectable={false}>◈  GCODE  //  COMMAND DECK</text>
              <box height={1} flexShrink={0} />
              <box flexShrink={0} onSizeChange={function () { setLogoWidth(this.width) }}><Logo /></box>
              <box height={1} flexShrink={0} />
              <text fg={neon.cyan} selectable={false}>{brand.tagline}</text>
            </box>
            <box width={32} flexDirection="column" paddingLeft={2} border={["left"]} borderColor={neon.violet} flexShrink={0}>
              <text fg={neon.magenta} selectable={false}>◢  START HERE</text>
              <box height={1} flexShrink={0} />
              <text fg={theme.text.base} selectable={false}>01  WRITE CODE</text>
              <text fg={neon.cyan} selectable={false}>02  FIX ISSUES</text>
              <text fg={theme.text.base} selectable={false}>03  SET AUTOMATIONS</text>
              <box height={1} flexShrink={0} />
              <text fg={theme.text.muted} selectable={false}>TYPE A REQUEST BELOW  ↘</text>
            </box>
          </box>
          <box height={2} flexShrink={0} />
        </Show>
        <UpdateNotification width={logoWidth()} />
        <Show when={dimensions().width >= 56 && dimensions().height >= 24}>
          <box width="100%" maxWidth={wide() ? 112 : 75} flexDirection="row" justifyContent="space-between" flexShrink={0}>
            <text fg={neon.magenta} selectable={false}>◢  CREATE / DEBUG / AUTOMATE</text>
            <text fg={theme.text.muted} selectable={false}>GCODE  ◉  WORKSPACE</text>
          </box>
        </Show>
        <box width="100%" maxWidth={wide() ? 112 : 75} zIndex={1000} paddingTop={1} flexShrink={0} position="relative">
          <Prompt ref={bind} placeholders={placeholder} disabled={forms().length > 0} />
        </box>
        <Show when={dimensions().width >= 56 && dimensions().height >= 24}>
          <box width="100%" maxWidth={wide() ? 112 : 75} flexDirection="row" justifyContent="space-between" flexShrink={0}>
            <text fg={neon.cyan} selectable={false}>╰─ INPUT CHANNEL OPEN</text>
            <text fg={neon.violet} selectable={false}>✦  YOUR NEXT IDEA STARTS HERE</text>
          </box>
        </Show>
        <box flexGrow={1} minHeight={0} />
      </box>
      <box width="100%" flexShrink={0}>
        <Slot path="home.footer" />
      </box>
      <Show when={forms()[0]?.id} keyed>
        {(_) => {
          const form = forms()[0]
          return form ? (
            <box position="absolute" zIndex={2000} left={0} right={0} bottom={1} paddingLeft={2} paddingRight={2}>
              <box width="100%">
                <FormPrompt form={form} />
              </box>
            </box>
          ) : null
        }}
      </Show>
    </>
  )
}

function HomeBackdrop() {
  const dimensions = useTerminalDimensions()
  const config = useConfig().data
  const theme = useTheme()
  const [frame, setFrame] = createSignal(0)
  const width = createMemo(() => Math.min(106, Math.max(0, dimensions().width - (dimensions().width >= 120 ? 30 : 4))))
  const phase = () => (config.animations === false ? 0 : frame())
  const line = (seed: number) =>
    Array.from({ length: width() }, (_, index) => {
      const position = (index + seed + phase()) % 37
      return position === 0 ? "✦" : position === 11 ? "✧" : position === 25 ? "·" : " "
    }).join("")
  const circuit = (seed: number) =>
    Array.from({ length: width() }, (_, index) => {
      const position = (index + seed + phase()) % 21
      return position === 0 ? "◆" : position === 1 || position === 20 ? "─" : position === 10 ? "┼" : "·"
    }).join("")
  const color = (value: RGBA, strength: number) => tint(theme.background.base, value, strength)

  createEffect(() => {
    if (config.animations === false || dimensions().width < 36 || dimensions().height < 20) return
    const timer = setInterval(() => setFrame((value) => (value + 1) % 777), 360)
    onCleanup(() => clearInterval(timer))
  })

  return (
    <Show when={dimensions().width >= 36 && dimensions().height >= 20}>
      <box position="absolute" top={1} left={0} width="100%" alignItems="center">
        <text fg={color(neon.violet, 0.62)} selectable={false}>
          {line(0)}
        </text>
        <text fg={color(neon.cyan, 0.48)} selectable={false}>
          {line(19)}
        </text>
        <text fg={color(neon.magenta, 0.44)} selectable={false}>{line(33)}</text>
      </box>
      <box position="absolute" bottom={1} left={0} width="100%" alignItems="center">
        <text fg={color(neon.cyan, 0.45)} selectable={false}>{circuit(0)}</text>
        <text fg={color(neon.magenta, 0.56)} selectable={false}>{circuit(11)}</text>
        <text fg={color(neon.violet, 0.4)} selectable={false}>{line(29)}</text>
      </box>
    </Show>
  )
}

function UpdateNotification(props: { width: number }) {
  const update = useUpdateNotification()
  const exit = useExit()
  const theme = useTheme()
  const [hovered, setHovered] = createSignal(false)
  const backdrop = () => (hovered() ? theme.background.action.primary.hovered : theme.background.base)
  createEffect(() => {
    update.notification()
    setHovered(false)
  })

  return (
    <Show when={update.notification()} keyed>
      {(state) => {
        const remote = state.source === "server" && state.remote
        return (
          <Show when={!remote || state.type === "available"}>
            <box
              flexShrink={0}
              flexDirection="row"
              justifyContent="center"
              width={props.width}
              maxWidth="100%"
              gap={1}
              backgroundColor={hovered() ? theme.background.action.primary.hovered : undefined}
              onMouseOver={() => setHovered(true)}
              onMouseOut={() => setHovered(false)}
              onMouseUp={() => {
                if (remote) return update.dismiss()
                if (state.type === "installed") return exit()
                update.open?.("notification")
              }}
            >
              <FadeInText fg={theme.text.muted} backdrop={backdrop()}>
                <Show when={!remote}>
                  <span style={{ fg: theme.text.action.primary.selected }}>
                    {state.type === "installed" ? "/exit" : "/update"}
                  </span>
                </Show>
                {remote
                  ? "remote server update available"
                  : state.type === "installed"
                    ? ` restart to use v${state.version}`
                    : ` to install v${state.version}`}
              </FadeInText>
            </box>
          </Show>
        )
      }}
    </Show>
  )
}
