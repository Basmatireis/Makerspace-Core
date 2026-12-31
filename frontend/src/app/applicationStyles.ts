/**
 * The build only preloads the stylesheets of index.html (see vite.config.ts): a stylesheet still on its way keeps
 * browsers from painting the first frame. This puts them to use and resolves once they apply. The development server
 * has none, its styles come with the modules.
 */
export async function applyApplicationStyles() {
  const links = [...document.querySelectorAll<HTMLLinkElement>('link[rel="preload"][as="style"]')];
  await Promise.all(
    links.map(
      (link) =>
        new Promise<unknown>((resolve) => {
          link.addEventListener('load', resolve, { once: true });
          // Without its styles the application is still better than no application.
          link.addEventListener('error', resolve, { once: true });
          // In the head it would blank the first frame again in Safari until it has arrived.
          link.rel = 'stylesheet';
          document.body.append(link);
        }),
    ),
  );
}
