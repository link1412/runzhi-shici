// Node module hooks for running the app's TypeScript sources headless (Node ≥ 23 strips types itself): the
// sources import each other without extensions, as Vite allows; add `.ts`.
export async function resolve(specifier, context, next) {
  try {
    return await next(specifier, context);
  } catch (e) {
    if (specifier.startsWith('.') && !/\.[cm]?[jt]s$/.test(specifier)) return next(specifier + '.ts', context);
    throw e;
  }
}
