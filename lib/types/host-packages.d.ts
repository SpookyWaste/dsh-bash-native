/**
 * Locating and importing the harness packages a component mounts by name.
 *
 * A profile plugin cannot resolve `@deepseek-ai/dsh-*` by a bare specifier the way a harness-owned
 * package can: the harness installation may live in `app.asar`, outside the profile's `node_modules`,
 * and Node's resolver would fall through to an unrelated global copy (or nothing). A packaged desktop
 * answers from its own `app.asar` first; otherwise the launcher-owned package service answers the same
 * question its own rows are resolved with, then `DSH_INSTALL_DIR`; only on a plain Node host does the
 * ordinary module resolve remain, because on an Electron host that resolve can reach a global copy from
 * another harness line.
 *
 * Imports go through an absolute `file:` URL rather than a package name, because the path the service
 * returns is the authority: under Electron, `import()` reads it from `app.asar` like any other package
 * the harness loaded.
 * @module dsh-bash-native/host-packages
 */
import type { Context } from '@deepseek-ai/cordis';
/** A Cordis plugin module's shape, either at the top level or under `default`. */
export interface HostPluginModule {
    /** The plugin's own name, as diagnostics show it. */
    readonly name?: string;
    /** The plugin body. */
    readonly apply: (...args: never[]) => unknown;
}
/**
 * Locate a harness package directory.
 *
 * Order: the packaged desktop `app.asar` layout, the launcher package service, `DSH_INSTALL_DIR`, then —
 * only on a plain Node host — a module resolve. The packaged layout leads on Electron because it is the
 * one copy guaranteed to belong to the running harness line; the profile or a global install can carry a
 * different line. A service that throws is recorded and does not stop the non-packaged fallbacks.
 * @param ctx - the component's context.
 * @param specifier - the package name, e.g. `@deepseek-ai/dsh-terminal-panel`.
 * @param base - the resolution base; defaults to this module's URL.
 * @returns the package root.
 * @throws when every source fails, naming what each one answered.
 */
export declare function resolveHostPackageDir(ctx: Context, specifier: string, base?: string): string;
/**
 * Import a harness package by name from the directory the host reports.
 * @param ctx - the component's context.
 * @param specifier - the package name.
 * @returns the module's plugin shape.
 * @throws when the package cannot be located, has no entry, or exports no `apply`.
 */
export declare function importHostPlugin(ctx: Context, specifier: string): Promise<HostPluginModule>;
/**
 * Import a plugin module from an absolute URL.
 * @param url - the entry's `file:` URL.
 * @param label - the package or entry name to use in diagnostics.
 * @returns the module's plugin shape.
 * @throws when the module cannot be imported or exposes no `apply`.
 */
export declare function importPluginUrl(url: string, label?: string): Promise<HostPluginModule>;
/**
 * Whether a harness package can be located, without importing it.
 * @param ctx - the component's context.
 * @param specifier - the package name.
 * @returns whether the package root was found.
 */
export declare function hasHostPackage(ctx: Context, specifier: string): boolean;
