import React from 'react';

/** A drop of blood falling into a lavender-cap tube: the tube used for a blood count. */
export const Logo: React.FC<{ size?: number }> = ({ size = 40 }) => (
  <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" focusable="false">
    <path d="M20 1.5c3.4 4.200 5 6.700 5 9.300a5 5 0 0 1-10 0c0-2.600 1.600-5.100 5-9.300z" fill="var(--blood)" stroke="var(--ink)" strokeWidth="1.4" />
    <path d="M12.500 18.500h15V32a7.500 7.500 0 0 1-15 0z" fill="var(--paper-3)" stroke="var(--ink)" strokeWidth="1.600" />
    <path d="M13.300 26h13.400v6a6.700 6.700 0 0 1-13.400 0z" fill="var(--blood)" />
    <path d="M10 17.500h20v3.600H10z" fill="var(--cap)" stroke="var(--ink)" strokeWidth="1.400" />
    <path d="M16 27.500v4.500" stroke="var(--on-dark)" strokeWidth="1.400" strokeLinecap="round" opacity=".7" />
  </svg>
);
