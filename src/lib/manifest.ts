import type { DatasetName } from "#data/fields.ts";
import type { Manifest } from "#lib/dataset.ts";

/** The stage suffix of a build that is not a release: `-snapshot-9`, `-pre1`, `-rc2`. */
const BUILD_SUFFIX = /^(?:snapshot-\d+|pre\d*|rc\d*)$/;

/** The release a snapshot, pre-release or release candidate belongs to. */
function buildBase(id: string): string | undefined {
  const dash = id.indexOf("-");
  // Version bases never contain a dash, the suffix may (`snapshot-9`).
  return dash > 0 && BUILD_SUFFIX.test(id.slice(dash + 1)) ? id.slice(0, dash) : undefined;
}

/** A removed build link lands on its release when that exists, else its newest sibling build, else the default. */
export function resolveVersion(manifest: Manifest | null, requested: string | undefined): string | null {
  if (!manifest) return null;
  if (requested && manifest.versions.some(version => version.id === requested)) return requested;
  const base = requested === undefined ? undefined : buildBase(requested);
  if (base) {
    // A released version wins over a build of it; otherwise take the newest build, entries are newest first.
    if (manifest.versions.some(version => version.id === base)) return base;
    const sibling = manifest.versions.find(version => buildBase(version.id) === base);
    if (sibling) return sibling.id;
  }
  return manifest.latest;
}

export function datasetPath(manifest: Manifest | null, version: string | null, name: DatasetName): string | undefined {
  if (!manifest || !version) return undefined;
  return manifest.versions.find(entry => entry.id === version)?.datasets[name];
}
