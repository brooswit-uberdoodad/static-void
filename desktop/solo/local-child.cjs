module.exports = ({
  executable, dataDir, probe, allowed,
  spawn = require('node:child_process').spawn
}) => ({
  start({ host, port }) {
    if (typeof allowed !== 'function' || !allowed(host, port))
      throw Error('Disallowed local bind')
    if (typeof probe !== 'function')
      throw Error('Missing local readiness probe')

    const child = spawn(executable, [
      'start',
      '--listen-addr', host + ':' + port,
      '--data-dir', dataDir,
      '--non-interactive'
    ], {
      env: {},
      shell: false,
      windowsHide: true,
      stdio: 'ignore'
    })

    let done = false, stopping = false, timer, retry

    const exited = new Promise(resolve => {
      const finish = () => {
        done = true
        clearTimeout(timer)
        clearTimeout(retry)
        resolve()
      }
      child.once('exit', finish)
      child.once('error', () => {
        if (!child.pid) finish()
      })
    })

    let cancel
    const ready = new Promise((resolve, reject) => {
      cancel = () => reject(Error('Startup cancelled'))
      exited.then(() => reject(Error('Early exit')))
      timer = setTimeout(
        () => reject(Error('Readiness timeout')), 10000
      )

      async function check() {
        if (done || stopping) return
        try {
          if (await probe(child, host, port) && !done && !stopping) {
            clearTimeout(timer)
            resolve()
            return
          }
        } catch {}
        if (!done && !stopping) retry = setTimeout(check, 100)
      }

      check()
    })

    function stop() {
      if (done) return exited
      if (stopping) return stopping
      clearTimeout(retry)
      clearTimeout(timer)
      cancel()
      stopping = new Promise((resolve, reject) => {
        const force = setTimeout(() => {
          if (!done) child.kill('SIGKILL')
        }, 3000)
        const deadline = setTimeout(() => reject(Error('Child exit unconfirmed')), 5000)
        exited.then(() => {
          clearTimeout(force)
          clearTimeout(deadline)
          resolve()
        })
        child.kill()
      })
      return stopping
    }

    return { ready, exited, stop }
  }
})
