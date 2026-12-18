/** The OS username on the dev server, "" in a production build (web/vite.config.ts); prefills the dev sign-in box. */
declare const __DEV_SIGN_IN_NAME__: string;

/** The build's `RULES_VERSION` (web/vite.config.ts): the commit in a deploy, "dev" on the dev server. */
declare const __RULES_VERSION__: string;

/** The build's release tag (web/vite.config.ts), e.g. "2026.12.17", from a release deploy; "" for any other build. */
declare const __RELEASE_TAG__: string;
