import React from 'react';
import { ArrowRight } from 'lucide-react';
import { navigate, type Route } from '../shell/routes';

/** Opens the page a chapter talks about. */
export const TryIt: React.FC<{ route: Route; children: React.ReactNode }> = ({ route, children }) => (
  <button type="button" className="ht-btn ht-btn-primary m-try" onClick={() => navigate(route)}>
    {children} <ArrowRight size={18} aria-hidden="true" />
  </button>
);

export const Steps: React.FC<{ items: [title: string, text: React.ReactNode][] }> = ({ items }) => (
  <ol className="m-steps">
    {items.map(([title, text]) => <li key={title}><b>{title}</b><p>{text}</p></li>)}
  </ol>
);

/** A word printed on a button or tab of the app. */
export const Key: React.FC<{ children: React.ReactNode }> = ({ children }) => <b className="m-key">{children}</b>;

export const Tip: React.FC<{ children: React.ReactNode }> = ({ children }) => <p className="m-tip">{children}</p>;
