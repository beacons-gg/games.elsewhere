/**
 * A fresh recovery phrase for a DM account, and the DID it opens, which the hosts that follow
 * this DM put in `ELSEWHERE_DM_DID`: `bun run dm:phrase`.
 */
import { createRecoveryPhrase, walletFromMnemonic } from "@beaconsgg/identity";

const phrase = createRecoveryPhrase();
console.log(`ELSEWHERE_DM_PHRASE=${phrase}`);
console.log(`ELSEWHERE_DM_DID=${walletFromMnemonic(phrase).account.did}`);
