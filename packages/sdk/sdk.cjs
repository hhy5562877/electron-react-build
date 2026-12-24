// @ts-check
const { open } = require('./runtime.cjs')
/** @type {ReturnType<open> | undefined} */
let pending

/** @returns {ReturnType<open>} */
function showOnboarding() {
  pending ??= open(require('electron'), process.platform, process.resourcesPath).finally(() => {
    pending = undefined
  })
  return pending
}

module.exports = { showOnboarding }
