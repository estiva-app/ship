/** Where Ship's sign-in is kept: apart from the sign-in client, for the signed-out page, which starts none of it. */
export const KEY_PREFIX = 'ship.estiva-id'
export const TOKEN_KEY = `${KEY_PREFIX}.token`
/** When a tab last signed out, so another tab can tell a sign-out from a refused renewal. */
export const SIGNED_OUT_KEY = `${KEY_PREFIX}.signed-out`
