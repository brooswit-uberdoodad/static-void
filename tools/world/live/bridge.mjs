// Private loopback Survey only. One connection and observer per explicit open.
export function installSurveyV1(DbConnection, observeV1, location) {
  const roomId = 'alpha'
  let active = null

  function close() {
    const session = active
    if (!session) return
    active = null // stop() invokes clear; disconnect can also notify us.
    try { session.observer?.stop() } catch {}
    try { session.conn?.disconnect() } catch {}
  }

  function open(host, send) {
    if (active || location?.origin !== 'http://127.0.0.1:8080' ||
        (host !== 1 && host !== 0) || typeof send !== 'function') return 0

    const session = { joining: false, joinId: null, next: 1 }
    active = session
    function fault() {
      if (active !== session) return
      close()
      send('SurveyV1', 'SurveyClosed', 'closed')
    }
    session.fault = fault

    function receive(json) {
      if (active !== session) return
      try {
        // observeV1 already checks the sender, applied window and epoch.
        const frame = JSON.parse(json)
        if (frame.roomId !== roomId || typeof frame.joinId !== 'string' || !frame.joinId ||
            (session.joinId === null ? frame.processed !== 0 : frame.joinId !== session.joinId))
          return fault()
        session.joinId = frame.joinId
        send('SurveyV1', 'SurveyFrame', json)
      } catch { fault() }
    }

    async function connected(conn) {
      if (active !== session || session.joining) return
      session.joining = true
      try {
        await conn.reducers.joinRoomV1({ roomId, intent: host ? 'host' : 'join' })
        if (active !== session) return
        session.observer = observeV1(conn, roomId, receive, fault)
      } catch { fault() }
    }

    try {
      session.conn = DbConnection.builder()
        .withUri('ws://127.0.0.1:3000')
        .withDatabaseName('survey-fixture')
        .onConnect(connected).onConnectError(fault).onDisconnect(fault)
        .build()
      return 1
    } catch {
      close()
      return 0
    }
  }

  function move(joinId, sequence, dx, dy) {
    const session = active
    if (!session?.observer || !session.joinId || joinId !== session.joinId ||
        sequence !== session.next || sequence > 0xffffffff ||
        !Number.isInteger(dx) || !Number.isInteger(dy) || Math.abs(dx) + Math.abs(dy) !== 1)
      return 0
    try {
      session.observer.move({ joinId, sequence, dx, dy }).catch(session.fault)
      session.next++
      return 1
    } catch {
      session.fault()
      return 0
    }
  }

  return { open, move, close }
}
