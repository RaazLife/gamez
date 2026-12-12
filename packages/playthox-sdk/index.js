import "./v1.js";

const globalSdk = () => {
  const sdk = globalThis.GamezSDK;
  if (!sdk) throw new Error("PlayThox SDK v1 did not attach to the current browser global.");
  return sdk;
};

export const GamezSDK = Object.freeze({
  get version() { return globalSdk().version; },
  get maxStateBytes() { return globalSdk().maxStateBytes; },
  connect(options) { return globalSdk().connect(options); },
});

export const connect = (...args) => GamezSDK.connect(...args);
export default GamezSDK;
