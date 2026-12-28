import { Color } from 'three';

/** Colours for WebGL and canvas drawings, read from styles/tokens.css. The second value is only used if the variable is missing. */
const FALLBACK = {
  paper: '#F3E7D3', 'paper-2': '#E9D8BC', 'paper-3': '#FBF4E6', ink: '#221314', 'ink-soft': '#6A5148',
  blood: '#B3121F', 'blood-deep': '#6B0D18', night: '#1D0A0D', plasma: '#E2AE3F', 'plasma-ink': '#7A5200',
  cap: '#7C6BB0', 'cap-ink': '#53438A', safe: '#2F6F62', 'safe-ink': '#22574C', 'on-dark': '#F8EBD8',
} as const;

export type Token = keyof typeof FALLBACK;

const cache = new Map<Token, string>();

export function token(name: Token): string {
  const known = cache.get(name);
  if (known) return known;
  const read = getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim() || FALLBACK[name];
  cache.set(name, read);
  return read;
}

export const color = (name: Token) => new Color(token(name));
export const mix = (a: Token, b: Token, t: number) => color(a).lerp(color(b), t);

export type Status = 'released' | 'review' | 'locked' | 'first';

export const STATUS: Record<Status, { word: string; token: Token; ink: Token }> = {
  released: { word: 'Released', token: 'safe', ink: 'safe-ink' },
  review: { word: 'Needs review', token: 'plasma', ink: 'plasma-ink' },
  locked: { word: 'Locked', token: 'blood', ink: 'blood' },
  first: { word: 'First sample', token: 'cap', ink: 'cap-ink' },
};
