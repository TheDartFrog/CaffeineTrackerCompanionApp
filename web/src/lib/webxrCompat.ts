/**
 * Runs an async setup callback (specifically Three.js `renderer.xr.setSession`) with
 * `XRWebGLBinding.prototype.createProjectionLayer` temporarily hidden so Three.js uses the
 * classic `XRWebGLLayer` (`baseLayer`) path instead of `XRProjectionLayer`.
 *
 * Chrome on Android (147+) exposes `XRWebGLBinding.prototype.createProjectionLayer`, which
 * triggers a Chromium `immersive-ar` compositing bug where camera passthrough, DOM overlays,
 * and hit-testing all run normally while Three.js 3D WebGL output renders completely invisible.
 *
 * Note: Three.js checks `'createProjectionLayer' in XRWebGLBinding.prototype` using the `in`
 * operator, so setting the property to `undefined` is NOT sufficient — the property must be
 * deleted from the prototype (or `globalThis.XRWebGLBinding` temporarily masked) for the
 * duration of `setSession`, then restored cleanly in `finally`.
 */
export async function withLegacyXrBaseLayer<T>(fn: () => Promise<T>): Promise<T> {
  const g = globalThis as Record<string, unknown>;
  const BindingCtor = g.XRWebGLBinding as { prototype?: Record<string, unknown> } | undefined;

  if (!BindingCtor?.prototype || !("createProjectionLayer" in BindingCtor.prototype)) {
    return fn();
  }

  const proto = BindingCtor.prototype;
  const protoDescriptor = Object.getOwnPropertyDescriptor(proto, "createProjectionLayer");
  const globalDescriptor = Object.getOwnPropertyDescriptor(g, "XRWebGLBinding");

  let deletedFromProto = false;
  let maskedGlobalBinding = false;

  try {
    if (protoDescriptor?.configurable !== false) {
      try {
        deletedFromProto = Reflect.deleteProperty(proto, "createProjectionLayer");
      } catch {
        deletedFromProto = false;
      }
    }

    if (!deletedFromProto || "createProjectionLayer" in proto) {
      try {
        Object.defineProperty(g, "XRWebGLBinding", {
          value: undefined,
          writable: true,
          configurable: true,
        });
        maskedGlobalBinding = true;
      } catch {
        // Best-effort fallback if the runtime locks both the prototype and global binding
      }
    }

    return await fn();
  } finally {
    if (maskedGlobalBinding) {
      if (globalDescriptor) {
        Object.defineProperty(g, "XRWebGLBinding", globalDescriptor);
      } else {
        g.XRWebGLBinding = BindingCtor;
      }
    }
    if (deletedFromProto && protoDescriptor) {
      Object.defineProperty(proto, "createProjectionLayer", protoDescriptor);
    }
  }
}
