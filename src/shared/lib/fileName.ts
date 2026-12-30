/** The last part of a path, on either kind of separator. */
export const fileName = (path: string) => path.split(/[\\/]/).pop() || path;
