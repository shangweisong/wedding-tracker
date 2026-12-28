import { normalizeMobile } from "../paynow.js";

// The number in .env.example: a copied-but-unedited file must not send gifts there.
const EXAMPLE_MOBILE = "+6591234567";

// Whether guest pages link to the PayNow gift page.
export function showsGiftLink(env = import.meta.env) {
  const mobile = normalizeMobile(env.VITE_PAYNOW_MOBILE);
  return env.VITE_ENABLE_ANGBAO !== "false" && env.VITE_SHOW_GIFT_LINK !== "false"
    && !!mobile && mobile !== EXAMPLE_MOBILE;
}
