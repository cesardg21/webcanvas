export function appPath(path: string): string {
    const base =
        document.querySelector<HTMLMetaElement>('meta[name="app-base-path"]')?.content ?? '';
    return `${base}${path}`;
}
