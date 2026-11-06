/**
 * Deep module for every project-local path seam: shared shape checks,
 * sensitive-segment presets, one composed verdict, and filesystem traversal
 * policies. The module binds neither host frameworks nor Node APIs — seams
 * inject their platform primitives — so the client half can import it too.
 * Each seam keeps only its policy parameters (root directory, length limits,
 * local name lists) and maps verdicts onto its own error types.
 */
export const WINDOWS_RESERVED_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu
export const ILLEGAL_NAME_CHARACTERS = /[<>:"|?*\x00-\x1f]/u
export const TRAILING_DOT_OR_SPACE = /[ .]$/u

/** Certificate and key material extensions; rejected by every seam. */
export const CERTIFICATE_FILE = /\.(?:pem|key|pfx|p12)$/iu
/** Dependency install directory; rejected by every seam. */
export const NODE_MODULES_SEGMENT = /^node_modules$/iu
/** Default bundler output directory; rejected by every seam. */
export const DIST_OUTPUT_SEGMENT = /^dist$/iu
/** Remaining generated-output directories; rejected by the prototype and shell seams. */
export const BUILD_OUTPUT_SEGMENTS = /^(?:build|coverage)$/iu

export type PathRejection =
  | 'invalid-path'
  | 'backslash'
  | 'segment-empty'
  | 'segment-dot'
  | 'segment-too-long'
  | 'illegal-characters'
  | 'trailing-dot-or-space'
  | 'windows-reserved'

export interface PathPolicyOptions {
  /** Maximum total path length; omitted means no length limit. */
  maxPathLength?: number
  /** Maximum single segment length; omitted means no length limit. */
  maxNameLength?: number
  /** Accepts '' as an empty path (directory roots). */
  allowEmpty?: boolean
}

export type PathNamesResult = { ok: true; names: string[] } | { ok: false; reason: PathRejection }

/** Validates path shape only; callers map rejections onto their own error types and messages. */
export function checkPathNames(value: unknown, options: PathPolicyOptions = {}): PathNamesResult {
  if (typeof value !== 'string' || (options.maxPathLength !== undefined && value.length > options.maxPathLength))
    return { ok: false, reason: 'invalid-path' }
  if (value.includes('\\')) return { ok: false, reason: 'backslash' }
  if (value === '') {
    if (options.allowEmpty) return { ok: true, names: [] }
    return { ok: false, reason: 'segment-empty' }
  }
  const names = value.split('/')
  for (const name of names) {
    if (!name) return { ok: false, reason: 'segment-empty' }
    if (name === '.' || name === '..') return { ok: false, reason: 'segment-dot' }
    if (options.maxNameLength !== undefined && name.length > options.maxNameLength) return { ok: false, reason: 'segment-too-long' }
    if (ILLEGAL_NAME_CHARACTERS.test(name)) return { ok: false, reason: 'illegal-characters' }
    if (TRAILING_DOT_OR_SPACE.test(name)) return { ok: false, reason: 'trailing-dot-or-space' }
    if (WINDOWS_RESERVED_NAME.test(name)) return { ok: false, reason: 'windows-reserved' }
  }
  return { ok: true, names }
}

export type PathSegmentRejection = PathRejection | 'sensitive-segment'

/** Declarative name policy a seam composes from the shared presets plus its own lists. */
export interface PathSegmentPolicy extends PathPolicyOptions {
  /** Rejects every dot-prefixed segment. */
  rejectDotSegments?: boolean
  /** Sensitive-name predicate; the shared presets supply its common members. */
  sensitiveSegment?: (name: string) => boolean
  /** Exact names exempt from sensitiveSegment; the trusted-template allowance. */
  sensitiveAllow?: ReadonlySet<string> | undefined
}

export type PathSegmentResult = { ok: true; names: string[] } | { ok: false; reason: PathSegmentRejection }

/** One verdict for shape and sensitive-name checks; callers map rejections onto their own error types. */
export function checkPathSegments(value: unknown, policy: PathSegmentPolicy = {}): PathSegmentResult {
  const checked = checkPathNames(value, policy)
  if (!checked.ok) return checked
  for (const name of checked.names) {
    if (policy.rejectDotSegments && name.startsWith('.')) return { ok: false, reason: 'sensitive-segment' }
    if (policy.sensitiveSegment !== undefined && !policy.sensitiveAllow?.has(name) && policy.sensitiveSegment(name))
      return { ok: false, reason: 'sensitive-segment' }
  }
  return checked
}

/** Minimal lstat surface the traversal needs; seams bind their host lstat. */
export interface PathSegmentInfo {
  isSymbolicLink(): boolean
}
export type PathSegmentLstat = (segment: string) => Promise<PathSegmentInfo>
/** Platform path joiner; seams bind node:path so this module stays environment-neutral. */
export type PathJoin = (...parts: string[]) => string
/** Synchronous realpath surface; seams bind their host realpath implementation. */
export type PathRealpathSync = (target: string) => string
/** Pure path operations the future-resolution walk needs. */
export interface PathOps {
  join: PathJoin
  dirname: (target: string) => string
  basename: (target: string) => string
}

/**
 * Walks root/segments left to right and returns the first segment that exists
 * as a symbolic link, or null when no existing segment is linked; missing
 * segments are tolerated so not-yet-created paths can still be screened.
 */
export async function linkedSegment(root: string, names: readonly string[], lstat: PathSegmentLstat, join: PathJoin): Promise<string | null> {
  let current = root
  for (const name of names) {
    current = join(current, name)
    const info = await lstat(current).catch((error: { code?: string }) => {
      if (error.code === 'ENOENT') return undefined
      throw error
    })
    if (info?.isSymbolicLink()) return name
  }
  return null
}

/** Resolve missing suffixes through their deepest existing ancestor without inventing a path authority. */
export function resolveFuture(target: string, realpath: PathRealpathSync, path: PathOps): string {
  const suffix: string[] = []
  let current = target
  while (true) {
    try { return path.join(realpath(current), ...suffix) } catch (error) {
      if ((error as { code?: string }).code !== 'ENOENT') throw error
      const parent = path.dirname(current)
      if (parent === current) throw error
      suffix.unshift(path.basename(current))
      current = parent
    }
  }
}
