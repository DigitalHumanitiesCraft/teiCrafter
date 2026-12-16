// GND identifiers as typed in the annotation dialog, which the authority
// lookup of this edition accepts besides its search (lobid.js).

/**
 * GND identifiers: digits with a check character, plain or, in the older
 * records of bodies and places, after a hyphen, where the digits may be few
 * (63291-0 Komotau, 35565-3 Home Office).
 */
export const isGndId = (/** @type {string} */ value) => /^(?:\d{1,10}-[\dX]|\d{6,10}[\dX])$/i.test(value.trim());
