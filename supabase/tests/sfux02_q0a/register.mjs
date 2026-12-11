// Registers ts-resolve.mjs for the Q0a parity harness (node --import). Test-only.
import { register } from "node:module";
register("./ts-resolve.mjs", import.meta.url);
