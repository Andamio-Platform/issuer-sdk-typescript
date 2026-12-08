// Injects the `Buffer` global the bundled code uses as a free identifier. The
// npm `buffer` package is the browser implementation of Node's Buffer.
import { Buffer } from "buffer";

export { Buffer };
