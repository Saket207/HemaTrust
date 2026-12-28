import React, { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion, useScroll, useSpring } from 'framer-motion';
import { ArrowRight, ListTree } from 'lucide-react';
import { Logo } from '../components/Logo';
import { navigate } from '../shell/routes';
import { CHAPTERS } from './chapters';
import { SwapDrawing } from './drawings';
import '../styles/workspace/b-proof.css';
import '../styles/workspace/b-charts.css';
import '../styles/workspace/b-manual.css';

const anchor = (id: string) => `manual-${id}`;

/** The user manual: an old laboratory handbook that teaches the whole site from zero. */
const ManualPage: React.FC = () => {
  const still = useReducedMotion();
  const book = useRef<HTMLDivElement>(null);
  const mobileList = useRef<HTMLDetailsElement>(null);
  const [current, setCurrent] = useState(CHAPTERS[0].id);
  const { scrollYProgress } = useScroll({ target: book, offset: ['start 0.3', 'end end'] });
  const progress = useSpring(scrollYProgress, { stiffness: 200, damping: 40 });

  useEffect(() => {
    // A chapter is "current" from the moment its title passes the upper third of the screen.
    const onScroll = () => {
      const line = window.innerHeight * 0.35;
      const passed = CHAPTERS.filter((c) => document.getElementById(anchor(c.id))!.getBoundingClientRect().top <= line);
      setCurrent((passed[passed.length - 1] ?? CHAPTERS[0]).id);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const jump = (id: string) => (e: React.MouseEvent) => {
    e.preventDefault(); // the address keeps #manual, so a reload stays on this page
    mobileList.current?.removeAttribute('open');
    const section = document.getElementById(anchor(id))!;
    section.scrollIntoView({ behavior: still ? 'auto' : 'smooth' });
    section.querySelector('h2')?.focus({ preventScroll: true });
  };

  const list = (
    <ol>
      {CHAPTERS.map((c, i) => (
        <li key={c.id}>
          <a href="#manual" onClick={jump(c.id)} aria-current={current === c.id ? 'true' : undefined}><span>{i + 1}</span>{c.title}</a>
        </li>
      ))}
    </ol>
  );
  const now = CHAPTERS.findIndex((c) => c.id === current);

  return (
    <div className="m-page">
      <header className="m-top">
        <a className="m-brand" href="#home"><Logo size={36} /> HemaTrust</a>
        <nav aria-label="Site">
          <a href="#home">The story</a>
          <button type="button" className="ht-btn ht-btn-primary" onClick={() => navigate('queue')}>Open the app</button>
        </nav>
      </header>

      <main>
        <section className="m-cover">
          <div>
            <h1>User manual</h1>
            <p>How to find out whose blood is in the tube. For people who have never seen a blood test from the inside.</p>
            <button type="button" className="ht-btn" onClick={jump(CHAPTERS[0].id)}>Start reading <ArrowRight size={18} aria-hidden="true" /></button>
          </div>
          <SwapDrawing />
        </section>

        <div className="m-book" ref={book}>
          <aside className="m-toc">
            <nav aria-label="Contents">
              <h2>Contents</h2>
              <div className="m-toc-list">
                <span className="m-toc-track" aria-hidden="true"><motion.i style={{ scaleY: still ? scrollYProgress : progress }} /></span>
                {list}
              </div>
            </nav>
          </aside>
          <details className="m-toc-mobile" ref={mobileList}>
            <summary><ListTree size={20} aria-hidden="true" /><span>{now + 1}. {CHAPTERS[now].title}</span><b>Contents</b></summary>
            <nav aria-label="Contents">{list}</nav>
          </details>

          <div className="m-chapters">
            {CHAPTERS.map((c, i) => (
              <section key={c.id} id={anchor(c.id)} className={`m-chapter m-chapter-${c.id}`} aria-labelledby={`${anchor(c.id)}-title`}>
                <h2 id={`${anchor(c.id)}-title`} tabIndex={-1}><span aria-hidden="true">{i + 1}</span>{c.title}</h2>
                {c.body}
              </section>
            ))}
          </div>
        </div>
      </main>

      <footer className="m-foot">
        <div>
          <p className="m-foot-brand"><Logo size={36} /> HemaTrust</p>
          <p>Research prototype, tested on simulated patients only. Not a medical device. Never use it to treat a person.</p>
        </div>
        <nav aria-label="More pages">
          <a href="#home">The story</a><a href="#queue">Open the app</a><a href="#limitations">Limits</a>
        </nav>
      </footer>
    </div>
  );
};

export default ManualPage;
