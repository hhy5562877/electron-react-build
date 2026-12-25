// @ts-check
const { writeFile } = require('node:fs/promises')
const { join } = require('node:path')

/** @param {{ appOutDir: string }} context */
module.exports = async function afterPack(context) {
  await writeFile(join(context.appOutDir, 'resources', 'business-hook.txt'), 'afterPack')
}
