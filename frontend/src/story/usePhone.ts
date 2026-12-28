import { useEffect, useState } from 'react';

const QUERY = '(max-width: 860px)';

/** True on phones and small tablets, where scenes are shorter and text stands above the picture. Same width as in story.css. */
export function usePhone(): boolean {
  const [phone, setPhone] = useState(() => window.matchMedia(QUERY).matches);
  useEffect(() => {
    const m = window.matchMedia(QUERY);
    const change = () => setPhone(m.matches);
    change();
    m.addEventListener('change', change);
    return () => m.removeEventListener('change', change);
  }, []);
  return phone;
}
