import "./v1.js";

const globalSdk = () => {
  const sdk = globalThis.PlayThoxSDK ?? globalThis.GamezSDK;
  if (!sdk) throw new Error("PlayThox SDK v1 did not attach to the current browser global.");
  return sdk;
};

export const PlayThoxSDK = Object.freeze({
  get version() { return globalSdk().version; },
  get maxStateBytes() { return globalSdk().maxStateBytes; },
  connect(options) { return globalSdk().connect(options); },
});

/** @deprecated Use PlayThoxSDK. */
export const GamezSDK = PlayThoxSDK;
export const connect = (...args) => PlayThoxSDK.connect(...args);
export default PlayThoxSDK;
