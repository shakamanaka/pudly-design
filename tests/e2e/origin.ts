/** Origin of the Pudly server under test; follows playwright.config.ts (PUDLY_E2E_PORT, default 5175). */
export const origin = `http://127.0.0.1:${process.env.PUDLY_E2E_PORT ?? '5175'}`;
