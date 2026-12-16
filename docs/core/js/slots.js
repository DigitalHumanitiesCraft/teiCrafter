// The edition the composition root works with: set once by boot.js after the
// edition passed its check and took the values of the core for the slots it
// leaves out. No other module sets it.

/** @type {any} */
export let edition = null;

/** @param {any} value */
export function setEdition(value) {
  edition = value;
}
