// @ts-check
const { writeFile } = require('node:fs/promises')
const { join } = require('node:path')

/** @param {{ appOutDir: string, packager: { getResourcesDir: (dir: string) => string } }} context */
module.exports = async function afterPack(context) {
  const resources = context.packager.getResourcesDir(context.appOutDir)
  await writeFile(join(resources, 'business-hook.txt'), 'afterPack')
}
