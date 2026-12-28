import React from 'react';
import { Eye, HelpCircle, Info } from 'lucide-react';
import { useInfo } from '../context/InfoModalContext';
import { INFO_REGISTRY, InfoTopic } from '../data/infoRegistry';
import '../styles/workspace/info-button.css';

interface InfoButtonProps {
  id?: string;
  topic?: InfoTopic;
  label?: string;
  iconType?: 'info' | 'eye' | 'help';
  size?: 'xs' | 'sm' | 'md';
  variant?: 'icon' | 'pill' | 'subtle';
  style?: React.CSSProperties;
}

const ICONS = { info: Info, eye: Eye, help: HelpCircle };
const ICON_SIZE = { xs: 18, sm: 20, md: 22 };

/** A small "i". The visible mark is small, but the area you can press is always 44px. */
export const InfoButton: React.FC<InfoButtonProps> = ({
  id, topic, label, iconType = 'info', size = 'sm', variant = 'icon', style,
}) => {
  const { openInfo, openCustomInfo } = useInfo();
  const Icon = ICONS[iconType];
  const name = topic?.title ?? (id ? INFO_REGISTRY[id]?.title : undefined) ?? 'this';

  const onClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    if (topic) openCustomInfo(topic);
    else if (id) openInfo(id);
  };

  return (
    <button type="button" className={`wk-i wk-i-${variant}`} onClick={onClick} style={style} aria-label={`${label ? `${label}. ` : ''}What does "${name}" mean?`}>
      <Icon size={ICON_SIZE[size]} aria-hidden="true" />
      {variant === 'pill' && label && <span>{label}</span>}
    </button>
  );
};
