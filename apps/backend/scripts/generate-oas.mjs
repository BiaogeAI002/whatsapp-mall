import { mkdir, readFile, writeFile } from "node:fs/promises"
import { existsSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { createRequire } from "node:module"
import { gunzipSync } from "node:zlib"
import { parse as parseYaml } from "yaml"

const require = createRequire(import.meta.url)
const swaggerInline = require("swagger-inline")
const {
  combineOAS,
} = require("@medusajs/medusa-oas-cli/dist/utils/combine-oas")
const {
  mergePathsAndSchemasIntoOAS,
} = require("@medusajs/medusa-oas-cli/dist/utils/merge-oas")
const { validate } = require("@readme/openapi-parser")

// Medusa 2.23.1 does not publish a versioned OAS artifact, while 2.23.0 does.
// Patch releases in this range have no public REST contract changes, so use the
// last published immutable spec and stamp the installed patch version ourselves.
const upstreamVersion = process.env.MEDUSA_OAS_UPSTREAM_VERSION || "2.23.0"
const installedVersion = "2.23.1"
const outputDir = path.resolve(process.argv[2] || path.join("oas"))
const baseUrl = "https://docs.medusajs.com/api/download"

const [admin, store] = await Promise.all([
  downloadSpec("admin"),
  downloadSpec("store"),
])

const combined = await combineOAS(admin, store)
const customOAS = await swaggerInline([path.resolve("src")], {
  base: path.join(tmpdir(), `medusa-store-${upstreamVersion}.yaml`),
  format: ".json",
})

mergePathsAndSchemasIntoOAS(combined, JSON.parse(customOAS))
combined.info = {
  ...combined.info,
  version: installedVersion,
}

const validation = await validate(JSON.parse(JSON.stringify(combined)))
if (!validation.valid) {
  throw new Error(`Generated OAS is invalid: ${validation.errors}`)
}

await mkdir(outputDir, { recursive: true })
await writeFile(
  path.join(outputDir, "combined.oas.json"),
  `${JSON.stringify(combined, null, 2)}\n`
)
console.log(
  `Generated ${path.join(outputDir, "combined.oas.json")} from Medusa ${upstreamVersion} + project routes, stamped ${installedVersion}.`
)

async function downloadSpec(type) {
  const target = path.join(tmpdir(), `medusa-${type}-${upstreamVersion}.yaml`)
  const cached = path.resolve(
    "oas",
    "upstream",
    `${type}-${upstreamVersion}.yaml.gz`
  )
  let text

  if (existsSync(cached)) {
    text = gunzipSync(await readFile(cached)).toString("utf8")
  } else {
    const response = await fetch(
      `${baseUrl}/${type}?version=${encodeURIComponent(upstreamVersion)}`,
      {
        headers: {
          "user-agent": "whatsapp-mall-t01-contract-generator",
        },
      }
    )
    if (!response.ok) {
      throw new Error(
        `Unable to download Medusa ${type} OAS ${upstreamVersion}: ${response.status}`
      )
    }
    text = await response.text()
  }

  await writeFile(target, text)
  return parseYaml(text)
}
