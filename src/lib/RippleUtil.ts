import * as rippleKeyPairs from 'ripple-keypairs'

/**
 * Derive an XRPL account (address + keypair) from a seed string.
 * Previously this wrapped `Wallet.fromSeed()` from the `xrpl` package, but the
 * only field any caller uses is `classicAddress`, and both branches of the old
 * if/else were identical. `ripple-keypairs` already provides exactly this
 * derivation and is the library used everywhere else in the app, so depending
 * on the multi-megabyte `xrpl` bundle just for this was pure weight.
 * Throws if the seed is malformed — callers rely on that (OpenPage and
 * AddAccountModal catch the error and surface `error.message` to the user).
 */
function getWallet(seed: string) {
  const keypair = rippleKeyPairs.deriveKeypair(seed)
  return {
    seed,
    publicKey: keypair.publicKey,
    privateKey: keypair.privateKey,
    classicAddress: rippleKeyPairs.deriveAddress(keypair.publicKey)
  }
}

/**
 * Generate a brand-new XRPL seed.
 */
function generateSeed(algorithm: 'ed25519' | 'ecdsa-secp256k1' = 'ed25519') {
  return rippleKeyPairs.generateSeed({ algorithm })
}

export { getWallet, generateSeed }
