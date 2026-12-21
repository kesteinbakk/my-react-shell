/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as auth from "../auth.js";
import type * as authGate from "../authGate.js";
import type * as crons from "../crons.js";
import type * as gates from "../gates.js";
import type * as http from "../http.js";
import type * as memberRemoval from "../memberRemoval.js";
import type * as otpRedeem from "../otpRedeem.js";
import type * as passkeys_ceremonyOrigin from "../passkeys/ceremonyOrigin.js";
import type * as passkeys_challenges from "../passkeys/challenges.js";
import type * as passkeys_enrol from "../passkeys/enrol.js";
import type * as passkeys_erase from "../passkeys/erase.js";
import type * as passkeys_limits from "../passkeys/limits.js";
import type * as passkeys_manage from "../passkeys/manage.js";
import type * as passkeys_provider from "../passkeys/provider.js";
import type * as passkeys_refusal from "../passkeys/refusal.js";
import type * as passkeys_retention from "../passkeys/retention.js";
import type * as passkeys_signIn from "../passkeys/signIn.js";
import type * as passkeys_store from "../passkeys/store.js";
import type * as passkeys_tables from "../passkeys/tables.js";
import type * as passkeys_verify from "../passkeys/verify.js";
import type * as registration from "../registration.js";
import type * as release from "../release.js";
import type * as requestIp from "../requestIp.js";
import type * as signIn from "../signIn.js";
import type * as signInChallengeCore from "../signInChallengeCore.js";
import type * as signInGate from "../signInGate.js";
import type * as signInIpGuard from "../signInIpGuard.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  auth: typeof auth;
  authGate: typeof authGate;
  crons: typeof crons;
  gates: typeof gates;
  http: typeof http;
  memberRemoval: typeof memberRemoval;
  otpRedeem: typeof otpRedeem;
  "passkeys/ceremonyOrigin": typeof passkeys_ceremonyOrigin;
  "passkeys/challenges": typeof passkeys_challenges;
  "passkeys/enrol": typeof passkeys_enrol;
  "passkeys/erase": typeof passkeys_erase;
  "passkeys/limits": typeof passkeys_limits;
  "passkeys/manage": typeof passkeys_manage;
  "passkeys/provider": typeof passkeys_provider;
  "passkeys/refusal": typeof passkeys_refusal;
  "passkeys/retention": typeof passkeys_retention;
  "passkeys/signIn": typeof passkeys_signIn;
  "passkeys/store": typeof passkeys_store;
  "passkeys/tables": typeof passkeys_tables;
  "passkeys/verify": typeof passkeys_verify;
  registration: typeof registration;
  release: typeof release;
  requestIp: typeof requestIp;
  signIn: typeof signIn;
  signInChallengeCore: typeof signInChallengeCore;
  signInGate: typeof signInGate;
  signInIpGuard: typeof signInIpGuard;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
