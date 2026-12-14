// The names every entry point exports, so an app using one signer imports
// everything from one path, and `SignerError` is the same class from every
// entry point. A new shared public name goes here, once.
export {
  SignerError,
  type Network,
  type Signer,
  type SignInOptions,
  type SignerErrorCode,
  type SignerOptions,
  type SignOptions,
  type SignInProof,
} from "./signer.js";
