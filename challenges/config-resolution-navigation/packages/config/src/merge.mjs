// Merge a resolved layer with an incoming override.
export function mergeLayer(base, incoming) {
  return { ...base, ...incoming };
}
