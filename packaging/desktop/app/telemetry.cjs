'use strict'
// Who may get the figures: the rules of TelemetrySettings.Refused (Runtime/Telemetry.cs)
// for the desktop app and, by telemetry/settings.cjs, the editor's tools and the
// collector. telemetry/cases.json holds both to them.
const APPROVAL = 'performance-only', LOCAL = 'http://127.0.0.1:4318/v1/metrics'
const environments = ['development', 'staging', 'production']
const loopback = /^http:\/\/(?:127\.0\.0\.1|\[::1\]):([0-9]{1,5})\/v1\/metrics$/
const remote = /^https:\/\/([a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+)(?::([0-9]{1,5}))?\/v1\/metrics$/
const port = text => +text > 0 && +text < 65536

/** {refused} with why telemetry stays off, or {to, environment}. */
function check({mode, endpoint, environment, approved} = {}) {
  const no = refused => ({refused})
  if (!mode || mode === 'off') return no('off')
  if (mode !== 'local' && mode !== 'personal') return no('unknown mode')
  const to = endpoint || (mode === 'local' ? LOCAL : ''), here = loopback.exec(to)
  if (mode === 'local') {
    if (!here || !port(here[1])) return no('local telemetry goes to a collector on this computer only')
    if (environment && environment !== 'local') return no('local telemetry has no other environment')
    return {to, environment: 'local'}
  }
  if (approved !== APPROVAL) return no("personal telemetry needs its owner's approval")
  if (!environments.includes(environment)) return no('personal telemetry needs an environment')
  const there = remote.exec(to)
  if (here ? !port(here[1]) : !there || there[2] !== undefined && !port(there[2])) return no("not a collector's address")
  // The provider's key stays with the collector, so a client has no business there.
  if (there && `.${there[1]}`.endsWith('.launchdarkly.com')) return no('a client never talks to the provider itself')
  return {to, environment}
}

/** The settings as a program's environment gives them. */
const fromEnv = (env = process.env) => ({mode: env.STATIC_VOID_TELEMETRY, endpoint: env.STATIC_VOID_TELEMETRY_ENDPOINT,
  environment: env.STATIC_VOID_TELEMETRY_ENVIRONMENT, approved: env.STATIC_VOID_TELEMETRY_APPROVED})

/** What the desktop app lets its game page do: hand it the settings (text) and reach the
 * one address they name (to). Nothing of either unless they were asked for and are right. */
function forPage(env = process.env) {
  const asked = fromEnv(env), {to, refused} = check(asked)
  return to ? {to, text: JSON.stringify({...asked, endpoint: to})} : {refused}
}

module.exports = {APPROVAL, LOCAL, environments, check, fromEnv, forPage}
