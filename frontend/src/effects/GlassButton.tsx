import React from 'react';
import './glass-button.css';

type Props = {
  children: React.ReactNode;
  tone?: 'blood' | 'clear' | 'dark';
  size?: 'md' | 'lg';
  href?: string;
} & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'>;

/** Glass button. The glass look is painted, not computed from the page behind it, so it costs nothing while scrolling. */
export const GlassButton: React.FC<Props> = ({ children, tone = 'clear', size = 'md', href, className = '', ...rest }) => {
  const body = (
    <>
      <span className="gb-lens" aria-hidden="true" />
      <span className="gb-shine" aria-hidden="true" />
      <span className="gb-text">{children}</span>
    </>
  );
  const cls = `gb gb-${tone} gb-${size} ${className}`;
  if (href) return <a className={cls} href={href}>{body}</a>;
  return <button type="button" className={cls} {...rest}>{body}</button>;
};
