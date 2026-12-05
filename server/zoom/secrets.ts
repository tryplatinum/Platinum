// Refresh tokens and the OAuth `state` are protected by the same code Google
// uses (server/google/secrets.ts). The key is ZOOM_TOKEN_KEY, never Google's.
// The functions take the key they are given and log nothing.

export { STATE_SECONDS, decryptToken, encryptToken, newNonce, signState, verifyState } from '../google/secrets.js'
