import { useEffect, useState } from 'react';

/** Every page has a plain #name, so a link can open it directly. */
export const ROUTES = [
  'home', // the story (landing page)
  'manual', // user manual
  'queue', // workspace pages below need a signed-in user
  'audit',
  'vault',
  'monitoring',
  'limitations',
  'config',
] as const;

export type Route = (typeof ROUTES)[number];
export const WORKSPACE_ROUTES: readonly Route[] = ['queue', 'audit', 'vault', 'monitoring', 'limitations', 'config'];

const read = (): Route => {
  const name = window.location.hash.replace('#', '');
  return (ROUTES as readonly string[]).includes(name) ? (name as Route) : 'home';
};

export const navigate = (route: Route) => {
  if (read() === route && window.location.hash) window.scrollTo({ top: 0 });
  window.location.hash = route;
};

/** Unknown hashes (for example section anchors inside a page) keep the current page. */
export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(read);
  useEffect(() => {
    const onHash = () => {
      const name = window.location.hash.replace('#', '');
      if (name && !(ROUTES as readonly string[]).includes(name)) return;
      setRoute(read());
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  return route;
}
