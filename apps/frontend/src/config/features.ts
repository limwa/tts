import { ENV } from 'varlock/env'

/**
 * Collaborative sessions need a Socket.IO server, which the current Bun/Elysia
 * backend does not provide. Hide the entry point and refuse to connect while it
 * is off. Set `VITE_APP_COLLAB_SESSIONS=true` to turn it back on once a
 * collaboration server exists.
 */
export const collabSessionsEnabled: boolean = ENV.VITE_APP_COLLAB_SESSIONS
