import { execFileSync } from 'node:child_process';
import { readFileSync, renameSync, statSync } from 'node:fs';
import path from 'node:path';

/**
 * Parse a binary GLB file's JSON chunk and collect LiftScene node/role/action counts.
 */
export function inspectGlbMetadata(glbPath) {
  const buf = readFileSync(glbPath);
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const roles = {};
  const actions = {};
  for (const n of gltf.nodes || []) {
    const e = n.extras || {};
    if (e.simRole) roles[e.simRole] = (roles[e.simRole] || 0) + 1;
    if (e.action) actions[e.action] = (actions[e.action] || 0) + 1;
  }
  return {
    bytes: buf.length,
    nodes: gltf.nodes?.length || 0,
    meshes: gltf.meshes?.length || 0,
    extensionsUsed: gltf.extensionsUsed || [],
    roles,
    actions,
  };
}

function sameCounts(a, b) {
  const keysA = Object.keys(a).sort();
  const keysB = Object.keys(b).sort();
  if (keysA.length !== keysB.length) return false;
  return keysA.every((k, i) => k === keysB[i] && a[k] === b[k]);
}

function main() {
  const target = path.resolve(process.argv[2] || 'dist/assets/elevator.glb');
  const tmpOut = `${target}.meshopt.tmp.glb`;
  const before = inspectGlbMetadata(target);

  const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  execFileSync(
    npxCmd,
    ['--yes', '@gltf-transform/cli', 'meshopt', target, tmpOut, '--level', 'medium'],
    { stdio: 'inherit', shell: process.platform === 'win32' }
  );

  const after = inspectGlbMetadata(tmpOut);
  if (
    !after.extensionsUsed.includes('EXT_meshopt_compression') ||
    after.nodes !== before.nodes ||
    after.meshes !== before.meshes ||
    !sameCounts(before.roles, after.roles) ||
    !sameCounts(before.actions, after.actions)
  ) {
    throw new Error(`GLB integrity check failed: before=${JSON.stringify(before)} after=${JSON.stringify(after)}`);
  }

  renameSync(tmpOut, target);
  const finalSize = statSync(target).size;
  console.log(
    `Optimized ${target}: ${before.bytes} -> ${finalSize} bytes (${Math.round((1 - finalSize / before.bytes) * 100)}% saved)`
  );
}

if (import.meta.main || process.argv[1] === import.meta.filename) {
  main();
}
