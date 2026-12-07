export * as HomeMemoryPlugin from "./home-memory.js"

import { define } from "@opencode/plugin/effect/plugin"
import { AbsolutePath } from "@opencode/schema/schema"
import { SessionID } from "@opencode/schema/session-id"
import type { SessionMessage } from "@opencode/schema/session-message"
import { FSUtil } from "@opencode/util/fs-util"
import { Global } from "@opencode/util/global"
import { Clock, DateTime, Effect, Option, Schema, Semaphore } from "effect"
import { createHash } from "node:crypto"
import path from "path"
import { Environment } from "../environment/index.js"
import { Flag } from "../flag.js"
import { Location } from "../location.js"
import { Reference } from "../reference.js"

const DAY = 24 * 60 * 60 * 1000
const MESSAGE_LIMIT = 4_000
const SESSION_LIMIT = 40_000
const TOTAL_LIMIT = 200_000

const State = Schema.Struct({ session: Schema.optional(SessionID), last: Schema.Finite })
const decodeState = Schema.decodeUnknownOption(State)

// Serializes maintenance across concurrently active locations of one signed-in user.
const locks = new Map<string, Semaphore.Semaphore>()
const lockFor = (directory: string) => {
  const current = locks.get(directory)
  if (current) return current
  const created = Semaphore.makeUnsafe(1)
  locks.set(directory, created)
  return created
}

const description = (directory: string, project: string) =>
  [
    "This private Gcode workspace belongs to the signed-in user and persists across chats. Its contents are not loaded automatically. When a request may depend on a past preference, decision, correction, or project fact, search and read the relevant notes before answering or asking the user to repeat it.",
    `- ${path.join(directory, "memory")}: stable facts and preferences about the user across projects.`,
    `- ${project}: notes for the current project only. Other projects have separate folders under ${path.join(directory, "memory", "projects")}. Rules every contributor should follow belong in the project's own AGENTS.md instead.`,
    `- ${path.join(directory, "docs")}: documents you write or manage for the user.`,
    `- ${path.join(directory, "scripts")}: reusable scripts you build for recurring tasks.`,
    "Save new stable facts when the user gives them, and update notes when they correct something. Keep files small and well named so search finds them. Do not save passwords, tokens, or other secrets here.",
  ].join("\n")

const maintenance = (
  directory: string,
  transcripts: string,
) => `Daily maintenance of your personal workspace. Nobody is watching; don't ask questions.

Your personal workspace is ${directory}, with memory/ (including memory/projects/<project-id>/ for notes that only apply to one project), docs/ and scripts/ folders. Below are this signed-in user's conversations since the last run (user and assistant text only, long messages cut). Each conversation includes its project ID.

1. Pick up anything worth remembering that isn't saved yet: preferences, facts about the user and the people and things in their life, decisions, corrections, recurring tasks. Put details that only apply to one project in memory/projects/<project-id>/ using the conversation's project ID. Skip one-off details, secrets and anything already saved.
2. Update what changed and delete what's stale or wrong.
3. Reorganize: merge duplicates, split files that grew too big, rename unclear files, keep the layout easy to grep.

Work only inside ${directory}. Finish with a short summary of what you added, changed and removed.

<conversations>
${transcripts}
</conversations>`

export const Plugin = define({
  id: "gcode.home-memory",
  effect: Effect.fn("HomeMemoryPlugin")(function* (ctx) {
    // The CLI sets this only after access verification. Without it, memory stays unavailable.
    const userID = process.env.GCODE_USER_ID?.trim()
    if (!userID) return
    // A verified Gcode user enables memory in release builds; explicit flag opt-outs still win.
    const flag = (yield* Flag.all).home_memory
    if (!flag.enabled && flag.source !== "default") return
    const environment = yield* Effect.serviceOption(Environment.Service)
    if (Option.isSome(environment) && !environment.value.local) return
    const global = yield* Global.Service
    const fs = yield* FSUtil.Service
    const location = yield* Location.Service
    const userKey = createHash("sha256").update(userID).digest("hex")
    const directory = path.join(global.data, "gcode", "users", userKey, "files")
    const project = path.join(directory, "memory", "projects", location.project.id)
    const stateKey = `state/users/${userKey}`
    const lock = lockFor(directory)

    yield* lock
      .withPermit(
        Effect.gen(function* () {
          yield* Effect.forEach(
            [
              path.join(directory, "memory"),
              path.join(directory, "memory", "projects"),
              project,
              path.join(directory, "docs"),
              path.join(directory, "scripts"),
            ],
            (target) => fs.ensureDir(target),
            { discard: true },
          )
        }),
      )
      .pipe(Effect.catchCause((cause) => Effect.logWarning("failed to prepare files workspace folders", { cause })))

    yield* ctx.reference.transform((editor) => {
      editor.add(
        "gcode-memory",
        Reference.LocalSource.make({
          type: "local",
          path: AbsolutePath.make(directory),
          description: description(directory, project),
        }),
      )
    })

    // Locations unload when idle, so this runs at most daily while any local location is active.
    const tick = lock
      .withPermit(
        Effect.gen(function* () {
          const now = yield* Clock.currentTimeMillis
          const state = decodeState(yield* ctx.storage.get(stateKey)).pipe(Option.getOrUndefined)
          // The first run only marks where to start, since there's nothing to maintain yet.
          if (!state) return yield* ctx.storage.set(stateKey, { last: now })
          if (now - state.last < DAY) return
          const transcripts = yield* collect(state.last, state.session)
          if (transcripts.length === 0) return yield* ctx.storage.set(stateKey, { ...state, last: now })
          const session = yield* existing(state.session)
          yield* ctx.storage.set(stateKey, { session, last: now })
          yield* ctx.session.prompt({
            sessionID: session,
            text: maintenance(directory, transcripts),
            delivery: "queue",
          })
        }),
      )
      .pipe(Effect.catchCause((cause) => Effect.logWarning("memory maintenance failed", { cause })))

    const existing = Effect.fnUntraced(function* (sessionID: SessionID | undefined) {
      if (sessionID) {
        const found = yield* ctx.session.get({ sessionID }).pipe(Effect.option)
        if (Option.isSome(found)) {
          if (!found.value.time.archived) yield* ctx.session.update({ sessionID, archived: true })
          return found.value.id
        }
      }
      const created = yield* ctx.session.create({
        title: "Memory maintenance",
        location: { directory: AbsolutePath.make(global.home) },
      })
      yield* ctx.session.update({ sessionID: created.id, archived: true })
      return created.id
    })

    const collect = Effect.fnUntraced(function* (since: number, exclude: SessionID | undefined) {
      const page = yield* ctx.session.list({
        parentID: null,
        order: "desc",
        limit: 100,
      })
      const recent = page.data.filter(
        (session) => session.id !== exclude && DateTime.toEpochMillis(session.time.updated) > since,
      )
      const sections = yield* Effect.forEach(recent, (session) =>
        ctx.session.context({ sessionID: session.id }).pipe(
          Effect.map((messages) =>
            transcript(session.title ?? session.id, session.projectID, session.location.directory, messages),
          ),
          Effect.orElseSucceed(() => ""),
        ),
      )
      return sections
        .filter((section) => section.length > 0)
        .reduce((all, section) => (all.length + section.length > TOTAL_LIMIT ? all : `${all}${section}\n\n`), "")
        .trim()
    })

    yield* tick.pipe(Effect.andThen(Effect.sleep("1 hour")), Effect.forever, Effect.forkScoped)
  }),
})

function transcript(title: string, projectID: string, directory: string, messages: readonly SessionMessage.Info[]) {
  const lines = messages.flatMap((message) => {
    if (message.type === "user") return [`user: ${cut(message.text)}`]
    if (message.type !== "assistant") return []
    const text = message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("")
    return text.length === 0 ? [] : [`assistant: ${cut(text)}`]
  })
  if (!lines.some((line) => line.startsWith("user: "))) return ""
  const body = lines.join("\n")
  return `<conversation title="${title.replaceAll('"', "'")}" project-id="${projectID.replaceAll('"', "'")}" directory="${directory.replaceAll('"', "'")}">\n${body.length > SESSION_LIMIT ? body.slice(-SESSION_LIMIT) : body}\n</conversation>`
}

function cut(text: string) {
  return text.length > MESSAGE_LIMIT ? `${text.slice(0, MESSAGE_LIMIT)} [cut]` : text
}
