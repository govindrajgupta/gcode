import { describe, expect } from "bun:test"
import fs from "fs/promises"
import path from "path"
import { Duration, Effect, Layer, Stream } from "effect"
import { App } from "@opencode/core/app"
import { ConfigPluginSource } from "@opencode/core/config/plugin/source"
import { AppNodeBuilder } from "@opencode/core/effect/app-node-builder"
import { Flag } from "@opencode/core/flag"
import { Instance } from "@opencode/core/instance"
import { Location } from "@opencode/core/location"
import { LocationServiceMap } from "@opencode/core/location-services"
import { Plugin } from "@opencode/core/plugin"
import { SdkPlugins } from "@opencode/core/plugin/sdk"
import { Reference } from "@opencode/core/reference"
import { AbsolutePath } from "@opencode/core/schema"
import { makeGlobalNode } from "@opencode/util/effect/app-node"
import { LayerNode } from "@opencode/util/effect/layer-node"
import { Global } from "@opencode/util/global"
import { Npm } from "@opencode/util/npm"
import { Bus } from "../../src/bus"
import { Database } from "../../src/database/database"
import { tempGlobalLayer } from "../fixture/global"
import { offlineModels } from "../fixture/models"
import { tmpdirScoped } from "../fixture/tmpdir"
import { testEffect } from "../lib/effect"
import { makeLocationServiceMap } from "../fixture/location-service-map"

const unexpected = (pkg: string) =>
  Effect.fail(new Npm.InstallFailedError({ add: [pkg], dir: "", cause: new Error(`Unexpected Npm call: ${pkg}`) }))

const instances = makeGlobalNode({
  service: LocationServiceMap.Service,
  layer: Layer.effect(
    LocationServiceMap.Service,
    Effect.gen(function* () {
      const global = yield* Global.Service
      const map = yield* makeLocationServiceMap(
        (ref: Location.Ref) => Instance.layer(ref, { discovery: false, replacements: bindings }),
        { idleTimeToLive: Duration.infinity },
      )
      const bindings: LayerNode.Replacements = [
        App.node.replace(App.configured({ channel: "dev" })),
        Global.node.replace(Layer.succeed(Global.Service, global)),
        offlineModels,
        ConfigPluginSource.node.replace(
          Layer.succeed(
            ConfigPluginSource.Service,
            ConfigPluginSource.Service.of({ operations: () => Effect.succeed([]), changes: () => Stream.never }),
          ),
        ),
        Npm.node.replace(
          Layer.succeed(
            Npm.Service,
            Npm.Service.of({
              add: unexpected,
              resolve: (name) => Effect.succeed({ directory: "", name }),
              check: () => Effect.succeed(false),
              update: unexpected,
              follows: () => Effect.succeed(false),
              reject: () => Effect.succeed(false),
              which: () => Effect.undefined,
            }),
          ),
        ),
        LocationServiceMap.node.replace(Layer.succeed(LocationServiceMap.Service, map)),
        Instance.node.replace(
          Layer.succeed(Instance.Service, { provide: (session) => Effect.provide(map.get(session.location)) }),
        ),
      ]
      return map
    }),
  ),
  deps: [Global.node],
})

const it = testEffect(
  AppNodeBuilder.build(
    LayerNode.group([Global.node, Database.node, Bus.node, SdkPlugins.node, LocationServiceMap.node]),
    [Global.node.replace(tempGlobalLayer), offlineModels, LocationServiceMap.node.replace(instances)],
  ),
)

const references = (directory: string) =>
  Effect.gen(function* () {
    const locations = yield* LocationServiceMap.Service
    return yield* Effect.gen(function* () {
      const plugins = yield* Plugin.Service
      yield* plugins.awaitActivation
      const service = yield* Reference.Service
      const location = yield* Location.Service
      return { list: yield* service.list(), project: location.project.id }
    }).pipe(
      Effect.scoped,
      Effect.provide(locations.get(Location.Ref.make({ directory: AbsolutePath.make(directory) }))),
    )
  })

const withUser = <A, E, R>(userID: string | undefined, effect: Effect.Effect<A, E, R>) =>
  Effect.acquireUseRelease(
    Effect.sync(() => {
      const previous = process.env.GCODE_USER_ID
      if (userID === undefined) delete process.env.GCODE_USER_ID
      else process.env.GCODE_USER_ID = userID
      return previous
    }),
    () => effect,
    (previous) =>
      Effect.sync(() => {
        if (previous === undefined) delete process.env.GCODE_USER_ID
        else process.env.GCODE_USER_ID = previous
      }),
  )

describe("HomeMemoryPlugin", () => {
  it.live("gives a verified user the same workspace across projects and separate project notes", () =>
    withUser(
      "user-one",
      Effect.gen(function* () {
        const project = yield* tmpdirScoped()
        const homeResult = yield* references(Global.Path.home)
        const projectResult = yield* references(project.path)
        const homeMemory = homeResult.list.find((reference) => reference.name === "gcode-memory")
        const projectMemory = projectResult.list.find((reference) => reference.name === "gcode-memory")
        const directory = homeMemory?.path ?? ""

        expect(directory).toContain(path.join("gcode", "users"))
        expect(directory.endsWith(path.join("files"))).toBe(true)
        expect(projectMemory?.path).toBe(homeMemory?.path)
        expect(homeMemory?.description).toContain(path.join(directory, "memory", "projects", homeResult.project))
        expect(projectMemory?.description).toContain(path.join(directory, "memory", "projects", projectResult.project))
        expect(homeMemory?.description).toContain(path.join(directory, "scripts"))

        const folders = yield* Effect.promise(() => fs.readdir(directory))
        expect(folders.toSorted()).toEqual(["docs", "memory", "scripts"])
        const memoryFolders = yield* Effect.promise(() => fs.readdir(path.join(directory, "memory")))
        expect(memoryFolders).toContain("projects")
      }).pipe(Effect.provideService(Flag.Overrides, undefined)),
    ),
  )

  it.live("stays off when the flag is off", () =>
    withUser(
      "user-one",
      Effect.gen(function* () {
        const project = yield* tmpdirScoped()
        const homeResult = yield* references(Global.Path.home)
        const projectResult = yield* references(project.path)
        expect(homeResult.list.map((reference) => reference.name)).not.toContain("gcode-memory")
        expect(projectResult.list.map((reference) => reference.name)).not.toContain("gcode-memory")
      }).pipe(Effect.provideService(Flag.Overrides, "-home_memory")),
    ),
  )

  it.live("keeps different users' memory in different directories", () =>
    Effect.gen(function* () {
      const firstProject = yield* tmpdirScoped()
      const secondProject = yield* tmpdirScoped()
      const first = yield* withUser("user-one", references(firstProject.path))
      const second = yield* withUser("user-two", references(secondProject.path))
      const firstPath = first.list.find((reference) => reference.name === "gcode-memory")?.path
      const secondPath = second.list.find((reference) => reference.name === "gcode-memory")?.path
      expect(firstPath).toBeDefined()
      expect(secondPath).toBeDefined()
      expect(firstPath).not.toBe(secondPath)
    }).pipe(Effect.provideService(Flag.Overrides, undefined)),
  )

  it.live("stays off without a verified user", () =>
    withUser(
      undefined,
      Effect.gen(function* () {
        const project = yield* tmpdirScoped()
        const result = yield* references(project.path)
        expect(result.list.map((reference) => reference.name)).not.toContain("gcode-memory")
      }).pipe(Effect.provideService(Flag.Overrides, undefined)),
    ),
  )
})
