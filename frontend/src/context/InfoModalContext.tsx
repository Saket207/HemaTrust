import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { Lightbulb } from 'lucide-react';
import { Dialog } from '../components/Dialog';
import { INFO_REGISTRY, InfoTopic } from '../data/infoRegistry';

interface InfoModalContextType {
  openInfo: (topicId: string) => void;
  openCustomInfo: (topic: InfoTopic) => void;
  closeInfo: () => void;
}

const InfoModalContext = createContext<InfoModalContextType | undefined>(undefined);

export const InfoModalProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [topic, setTopic] = useState<InfoTopic | null>(null);

  const openInfo = useCallback((topicId: string) => {
    const found = INFO_REGISTRY[topicId];
    if (found) setTopic(found);
    else console.warn(`Info topic not found: ${topicId}`);
  }, []);
  const closeInfo = useCallback(() => setTopic(null), []);
  const value = useMemo(() => ({ openInfo, openCustomInfo: setTopic, closeInfo }), [openInfo, closeInfo]);

  return (
    <InfoModalContext.Provider value={value}>
      {children}
      {topic && (
        <Dialog
          title={topic.title}
          label={topic.category}
          icon={<Lightbulb size={22} />}
          size="sm"
          sheet
          onClose={closeInfo}
          footer={<button type="button" className="ht-btn ht-btn-primary" onClick={closeInfo}>Close</button>}
        >
          <p className="wk-info-lead">{topic.simpleExplanation}</p>
          <dl className="wk-info-list">
            <div><dt>What it does</dt><dd>{topic.whatItDoes}</dd></div>
            <div><dt>Why it matters</dt><dd>{topic.whyItMatters}</dd></div>
            <div><dt>Remember</dt><dd>{topic.whatToUnderstand}</dd></div>
          </dl>
          {topic.technicalNote && <p className="wk-info-note">For experts: {topic.technicalNote}</p>}
        </Dialog>
      )}
    </InfoModalContext.Provider>
  );
};

export const useInfo = () => {
  const context = useContext(InfoModalContext);
  if (!context) throw new Error('useInfo must be used within an InfoModalProvider');
  return context;
};
