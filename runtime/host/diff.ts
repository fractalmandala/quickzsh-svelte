/**
 * Commit->patch diffing, adapted from quickzsh-main's reconciler
 * (`diffNodes` / `buildPatchMessage`, same semantics): same-shape trees diff
 * field-by-field into `NodePatch` ops; anything structural (type change,
 * child count change, too many ops, surface spec change) falls back to a
 * whole-surface `replace`. The Swift host's patch applier is unchanged.
 */

import type { NodePatch, RuntimeMessage, SurfaceDescriptor, UINode } from "../protocol";

export function deepEqual(a: any, b: any): boolean {
  if (a === b) return true;
  if (a == null || b == null || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  if (Array.isArray(b)) return false;
  let aCount = 0;
  for (const k in a) {
    if (a[k] === undefined) continue;
    aCount++;
    if (!deepEqual(a[k], b[k])) return false;
  }
  let bCount = 0;
  for (const k in b) {
    if (b[k] !== undefined) bCount++;
  }
  return aCount === bCount;
}

function diffNodes(prev: UINode, next: UINode, path: number[], ops: NodePatch[], maxOps: number): boolean {
  if (prev === next) return true;
  if (prev.type !== next.type) {
    ops.push({ path: path.slice(), replace: next });
    return ops.length <= maxOps;
  }

  const prevChildren = prev.children;
  const nextChildren = next.children;
  const prevLen = prevChildren ? prevChildren.length : 0;
  const nextLen = nextChildren ? nextChildren.length : 0;
  if (prevLen !== nextLen) {
    ops.push({ path: path.slice(), replace: next });
    return ops.length <= maxOps;
  }

  let set: Record<string, any> | null = null;
  let del: string[] | null = null;
  for (const k in next) {
    if (k === "children") continue;
    const nv = (next as any)[k];
    const pv = (prev as any)[k];
    if (nv === pv) continue;
    if (nv === undefined) {
      if (pv !== undefined) (del ??= []).push(k);
    } else if (!deepEqual(pv, nv)) {
      (set ??= {})[k] = nv;
    }
  }
  for (const k in prev) {
    if (k === "children") continue;
    if ((prev as any)[k] !== undefined && (next as any)[k] === undefined) {
      if (!del || !del.includes(k)) (del ??= []).push(k);
    }
  }

  if (set || del) {
    const op: NodePatch = { path: path.slice() };
    if (set) op.set = set;
    if (del) op.del = del;
    ops.push(op);
    if (ops.length > maxOps) return false;
  }

  if (prevLen > 0) {
    for (let i = 0; i < prevLen; i++) {
      path.push(i);
      const ok = diffNodes(prevChildren![i]!, nextChildren![i]!, path, ops, maxOps);
      path.pop();
      if (!ok) return false;
    }
  }
  return true;
}

export type PatchMessage = Extract<RuntimeMessage, { type: "patch" }>;

export function buildPatchMessage(prev: SurfaceDescriptor[], next: SurfaceDescriptor[]): PatchMessage | null {
  const prevMap = new Map(prev.map((s) => [s.id, s]));
  const nextIds = new Set(next.map((s) => s.id));
  const order = next.map((s) => s.id);

  let orderChanged = prev.length !== next.length;
  const replace: SurfaceDescriptor[] = [];
  const patches: SurfacePatchList = [];

  type SurfacePatchList = Array<{ id: string; ops: NodePatch[] }>;

  for (let i = 0; i < next.length; i++) {
    const s = next[i]!;
    if (i >= prev.length || (!orderChanged && prev[i]!.id !== s.id)) orderChanged = true;

    const old = prevMap.get(s.id);
    if (!old) {
      replace.push(s);
      continue;
    }
    if (!deepEqual(old.surface, s.surface)) {
      replace.push(s);
      continue;
    }
    if (!old.root && !s.root) continue;
    if (!old.root || !s.root) {
      replace.push(s);
      continue;
    }
    const ops: NodePatch[] = [];
    const path: number[] = [];
    if (!diffNodes(old.root, s.root, path, ops, 64)) {
      replace.push(s);
    } else if (ops.length > 0) {
      patches.push({ id: s.id, ops });
    }
  }

  const remove: string[] = [];
  for (const s of prev) {
    if (!nextIds.has(s.id)) remove.push(s.id);
  }

  if (!orderChanged && remove.length === 0 && replace.length === 0 && patches.length === 0) {
    return null;
  }

  const msg: PatchMessage = { type: "patch", order };
  if (remove.length > 0) msg.remove = remove;
  if (replace.length > 0) msg.replace = replace;
  if (patches.length > 0) msg.patches = patches;
  return msg;
}
