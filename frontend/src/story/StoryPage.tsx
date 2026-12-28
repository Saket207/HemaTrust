import { useRef } from 'react';
import { motion, useMotionValueEvent, useReducedMotion, useScroll, type MotionValue } from 'framer-motion';
import { useScrub } from './useScrub';
import { ArrowDown, ArrowRight, BookOpen, ClipboardCheck, FlaskConical, Pill, Stamp, TestTube2, UserRoundX } from 'lucide-react';
import { BloodCells3D } from '../effects/BloodCells3D';
import { GlassButton } from '../effects/GlassButton';
import { Parallax } from '../effects/Parallax';
import { Tube3D } from '../effects/Tube3D';
import { TubeSwap3D } from '../effects/TubeSwap3D';
import metrics from '../demo/data/metrics.json';
import { ErrorBoundary } from '../shell/ErrorBoundary';
import { Fingerprint } from './Fingerprint';
import { Handwriting } from './Handwriting';
import { ScrollFilm } from './ScrollFilm';
import { SAMPLES, check, times } from './asha';
import { FirstTest } from './FirstTest';
import { TryIt } from './TryIt';
import { usePhone } from './usePhone';
import { ZoomFilm, type Shot } from './ZoomFilm';
import './story.css';

const media = (name: string) => `${import.meta.env.BASE_URL}media/${name}`;

const SHOTS: Shot[] = [
  { src: 'ward.webp', focus: [48, 36], alt: 'An old photo of a long hospital ward with beds on both sides', line: 'It starts on a normal, busy morning.', sub: 'One ward, many beds, and a blood test for almost everyone.' },
  { src: 'nurse.webp', focus: [53, 40], alt: 'An old photo of a nurse in a white cap treating the arm of a seated patient', line: 'A nurse takes a little blood.', sub: 'It goes into a small tube. A label with the patient\'s name goes on the tube.' },
  { src: 'tube.webp', focus: [49, 55], alt: 'A gloved hand holding a small tube of dark red blood', line: 'From now on, the label speaks for the patient.', sub: 'The lab never meets the patient. It only sees the name on the tube.' },
];

const SWAP_LINES: { at: [number, number]; title: string; text: string }[] = [
  { at: [-0.1, 0.25], title: 'Asha and Meera both gave blood.', text: 'Two patients, two tubes, two labels.' },
  { at: [0.25, 0.53], title: 'The nurse is called away for one moment.', text: 'The two labels go on the wrong tubes.' },
  { at: [0.53, 0.79], title: 'This tube says Asha. The blood is Meera\'s.', text: 'Nobody can see it. All blood looks the same.' },
  { at: [0.79, 1.1], title: 'It has a name: wrong blood in tube.', text: 'A study of many hospitals found it in about 1 of every 2,000 to 2,500 samples.' },
];

const FILM_LINES: { at: [number, number]; title: string; text: string }[] = [
  { at: [-0.1, 0.32], title: 'The tubes travel to the lab.', text: 'The mistake travels with them.' },
  { at: [0.32, 0.66], title: 'The lab does everything right.', text: 'The machine measures the blood perfectly.' },
  { at: [0.66, 1.1], title: 'The numbers look normal.', text: 'They are correct numbers. They are just not Asha\'s.' },
];

const HARM = [
  { icon: FlaskConical, title: 'The wrong blood', text: 'If the tube decides her blood group, Asha could be given blood that harms her.' },
  { icon: Pill, title: 'The wrong medicine', text: 'Doctors choose treatments and doses from these numbers.' },
  { icon: UserRoundX, title: 'A hidden illness', text: 'Meera\'s real result now sits under someone else\'s name. Her problem can be missed too.' },
];

const Caption: React.FC<{ line: (typeof SWAP_LINES)[number]; progress: MotionValue<number> }> = ({ line, progress }) => {
  const [a, b] = line.at;
  const opacity = useScrub(progress, [a, a + 0.025, b - 0.02, b], [0, 1, 1, 0]);
  const y = useScrub(progress, [a, a + 0.04], [24, 0]);
  return (
    <motion.div className="sw-caption" style={{ opacity, y }}>
      <h2>{line.title}</h2>
      <p>{line.text}</p>
    </motion.div>
  );
};

const Swap: React.FC = () => {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const phone = usePhone();
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end end'] });
  if (reduce)
    return (
      <section className="sw sw-still">
        <TubeSwap3D progress={scrollYProgress} className="sw-drawing" />
        {SWAP_LINES.map((l) => <div key={l.title}><h2>{l.title}</h2><p>{l.text}</p></div>)}
      </section>
    );
  return (
    <section ref={ref} className="sw" style={{ height: phone ? '370vh' : '460vh' }}>
      <div className="st-pin">
        <ErrorBoundary fallback={null}><TubeSwap3D progress={scrollYProgress} className="sw-stage" /></ErrorBoundary>
        {SWAP_LINES.map((l) => <Caption key={l.title} line={l} progress={scrollYProgress} />)}
      </div>
    </section>
  );
};

const Header: React.FC = () => {
  const ref = useRef<HTMLElement>(null);
  const { scrollY } = useScroll();
  useMotionValueEvent(scrollY, 'change', (v) => ref.current?.classList.toggle('is-down', v > window.innerHeight * 0.7));
  return (
    <header ref={ref} className="st-header">
      <a href="#home" className="st-logo">
        <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M12 2c4.500 5.500 7 8.600 7 12.200A7 7 0 0 1 5 14.200C5 10.600 7.500 7.500 12 2z" fill="currentColor" /></svg>
        HemaTrust
      </a>
      <nav aria-label="Main">
        <a href="#manual"><span className="st-long">User&nbsp;</span>Manual</a>
        <a href="#queue" className="st-open">Open<span className="st-long">&nbsp;the</span>&nbsp;app</a>
      </nav>
    </header>
  );
};

type Step = { title: string; text: string; fact: string };
const useSteps = (): Step[] => {
  const e = check(SAMPLES.swapped.values);
  const mcv = e.evidence!.per_parameter.mcv!;
  return [
    { title: 'Is this result possible at all?', text: 'First it looks for numbers that no living person can have. Those stop at once.', fact: 'Meera\'s numbers are all possible, so the check goes on.' },
    { title: 'Does it fit this patient\'s past?', text: 'It compares seven blood values with the patient\'s own earlier results. Recent results count more.', fact: `Asha's cell size should be ${mcv.expected_low.toFixed(1)} to ${mcv.expected_high.toFixed(1)}. The tube says ${mcv.observed.toFixed(1)}.` },
    { title: 'Would it fit a stranger better?', text: 'It then asks how likely these numbers are for any other patient, and compares the two answers.', fact: `Here a stranger fits about ${times(e.evidence!.log10_lr)} times better than Asha.` },
    { title: 'Is there a good reason for the change?', text: 'A blood transfusion, bleeding, pregnancy or strong medicine can change blood. If staff recorded one, the range becomes wider.', fact: 'Nothing was recorded for Asha.' },
    { title: 'A second opinion', text: 'A machine learning model looks at the same facts. It can ask for a review. It can never release a tube that was stopped.', fact: e.routing === 'HARD_LOCK' ? 'Result: this tube is locked before the doctor sees it.' : 'Result: this tube is held for a person to check.' },
  ];
};

const Method: React.FC = () => {
  const steps = useSteps();
  const reduce = useReducedMotion();
  const locked = check(SAMPLES.swapped.values).routing === 'HARD_LOCK';
  return (
    <section className="me">
      <div className="me-in">
        <div className="me-head">
          <h2>HemaTrust asks five simple questions</h2>
          <p>It checks every new blood count in a moment, before the result reaches the doctor.</p>
          <div className="me-tube"><ErrorBoundary fallback={null}><Tube3D label="Asha" bed="Bed 4" status={locked ? 'locked' : 'review'} /></ErrorBoundary></div>
        </div>
        <ol className="me-steps">
          {steps.map((s, i) => (
            <motion.li key={s.title} initial={reduce ? false : { opacity: 0, y: 40 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: 0.4 }} transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }} style={{ top: `${110 + i * 14}px` }}>
              <h3>{s.title}</h3>
              <p>{s.text}</p>
              <p className="me-fact">{s.fact}</p>
            </motion.li>
          ))}
        </ol>
      </div>
    </section>
  );
};

const Numbers: React.FC = () => {
  const reduce = useReducedMotion();
  const methods = metrics.methods as { method: string; sensitivity: number; false_alarm_rate: number; real_world_ppv: number }[];
  const ours = methods.find((m) => m.method.includes('ML'))!;
  const old = methods.find((m) => m.method.startsWith('Classic'))!;
  const caught = Math.round(ours.sensitivity * 100);
  const bars = [
    { name: 'HemaTrust', caught: ours.sensitivity, wrong: ours.false_alarm_rate, main: true },
    { name: 'Usual simple check', caught: old.sensitivity, wrong: old.false_alarm_rate, main: false },
  ];
  const perTen = (r: number) => Math.round(r * 10000).toLocaleString('en-US');
  return (
    <section className="nu">
      <div className="nu-in">
        <div>
          <h2>It finds about {caught} of every 100 mix-ups</h2>
          <p>We tested it on {metrics.cohort.patients.toLocaleString('en-US')} simulated patients, not real ones. A real hospital study is the next step.</p>
          <p>No blood test can find every mix-up, because two people can have almost the same blood. Mix-ups are also rare, so most alarms turn out to be false: about 1 in {Math.round(1 / ours.real_world_ppv)} is a real one. That is why a person always decides.</p>
        </div>
        <div className="nu-charts">
          <figure>
            <figcaption>Mix-ups found, out of 100</figcaption>
            {bars.map((b) => (
              <div className="nu-row" key={b.name}><span>{b.name}</span>
                <motion.i className={b.main ? 'is-main' : ''} style={{ width: `${b.caught * 62}%` }} initial={reduce ? false : { scaleX: 0 }} whileInView={{ scaleX: 1 }} viewport={{ once: true }} transition={{ duration: 0.9 }} />
                <b>{Math.round(b.caught * 100)}</b></div>
            ))}
          </figure>
          <figure>
            <figcaption>Good samples stopped by mistake, out of 10,000</figcaption>
            {bars.map((b) => (
              <div className="nu-row" key={b.name}><span>{b.name}</span>
                <motion.i className={b.main ? 'is-main' : ''} style={{ width: `${(b.wrong / old.false_alarm_rate) * 62}%` }} initial={reduce ? false : { scaleX: 0 }} whileInView={{ scaleX: 1 }} viewport={{ once: true }} transition={{ duration: 0.9 }} />
                <b>{perTen(b.wrong)}</b></div>
            ))}
          </figure>
          <a className="nu-more" href="#monitoring">See every number in the app</a>
        </div>
      </div>
    </section>
  );
};

const USE = [
  { icon: TestTube2, title: 'Enter the sample', text: 'Choose the patient and type the seven blood values.' },
  { icon: ClipboardCheck, title: 'Read the stamp', text: 'Released, needs review, locked, or first sample.' },
  { icon: Stamp, title: 'A doctor decides', text: 'They approve it, reject it, or ask for new blood.' },
  { icon: BookOpen, title: 'The record is kept', text: 'The decision gets a fingerprint that anyone can check.' },
];

const CREDITS: [string, string][] = [
  ['Hospital ward, Library of Congress', 'https://www.rawpixel.com/image/2301113/free-photo-image-spanish-flu-plague-hospital'],
  ['Nurse and patient, Library of Congress', 'https://www.rawpixel.com/image/7006627/public-health-service-nurse-treating-patient'],
  ['Doctor, nurse and patient, Library of Congress', 'https://www.rawpixel.com/image/12149585/image-person-art-book'],
  ['Blood sample tube', 'https://www.rawpixel.com/image/5911629/image-public-domain-person-doctor'],
  ['Blood bags', 'https://www.rawpixel.com/image/5923936/photo-image-public-domain-free-object'],
  ['Film: corridor', 'https://mixkit.co/free-stock-video/doctor-walking-down-a-hospital-hallway-4779/'],
  ['Film: laboratory', 'https://mixkit.co/free-stock-video/scientist-working-with-blood-in-a-laboratory-4711/'],
  ['Film: microscope', 'https://mixkit.co/free-stock-video/woman-looking-into-the-scope-of-a-microscope-4712/'],
  ['Receipt printer, emiralbayrak038', 'https://21st.dev/@emiralbayrak038/components/receipt-printer'],
  ['Scroll film idea, systra-tools', 'https://21st.dev/@systra-tools/components/stone-house-scroll-hero'],
];

/** The landing page: the whole project told as one story. */
const StoryPage: React.FC = () => {
  const reduce = useReducedMotion();
  const phone = usePhone();
  const hero = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: hero, offset: ['start start', 'end start'] });
  const drift = useScrub(scrollYProgress, [0, 1], [0, -140]);
  const fade = useScrub(scrollYProgress, [0, 0.5], [1, 0]);

  const startStory = () => document.getElementById('story')?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' });

  return (
    <div className="st">
      <Header />
      <main>
        <section ref={hero} className="he">
          <ErrorBoundary fallback={null}><BloodCells3D className="he-cells" progress={scrollYProgress} background="vein" density="calm" /></ErrorBoundary>
          <motion.div className="he-copy" style={reduce ? undefined : { y: drift, opacity: fade }}>
            <h1>Whose blood is in this tube?</h1>
            <p>Sometimes a blood tube gets the wrong name. The test is perfect, but the patient is wrong. HemaTrust helps the lab notice in time.</p>
            <div className="he-actions">
              <GlassButton tone="blood" size="lg" onClick={startStory}>See how it happens <ArrowDown size={20} aria-hidden="true" /></GlassButton>
              <GlassButton tone="dark" size="lg" href="#queue">Open the app <ArrowRight size={20} aria-hidden="true" /></GlassButton>
            </div>
          </motion.div>
          <div className="he-tube"><ErrorBoundary fallback={null}><Tube3D label="Asha" bed="Bed 4" status="first" /></ErrorBoundary></div>
        </section>

        <section id="story" aria-label="A normal morning in a hospital"><ZoomFilm shots={SHOTS} /></section>
        <Swap />
        <section aria-label="The tube goes to the lab"><ScrollFilm lines={FILM_LINES} /></section>

        <Parallax height={phone || reduce ? 'auto' : '125vh'} className="ha" layers={[{ src: media('bags.webp'), depth: 0.1, className: 'ha-photo', alt: 'Bags of donated blood hanging in a row' }]}>
          <div className="ha-in">
            <h2>Then the wrong numbers reach the doctor</h2>
            <ul>
              {HARM.map(({ icon: Icon, title, text }) => (
                <motion.li key={title} initial={reduce ? false : { opacity: 0, y: 50, rotate: -1.5 }} whileInView={{ opacity: 1, y: 0, rotate: 0 }} viewport={{ once: true, amount: 0.3 }} transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}>
                  <Icon size={30} aria-hidden="true" /><h3>{title}</h3><p>{text}</p>
                </motion.li>
              ))}
            </ul>
          </div>
        </Parallax>

        <Handwriting />
        <Method />
        <TryIt />
        <FirstTest />

        <section className="do">
          <img src={media('doctor.webp')} alt="An old photo of a doctor holding a patient's hand while a nurse looks on" loading="lazy" />
          <div className="do-copy">
            <h2>The computer never decides alone</h2>
            <p>When a tube is stopped, a doctor who studies blood (a pathologist) looks at the reasons in plain words. They can release it, reject it, or ask for new blood.</p>
            <p>HemaTrust also looks for the other half of the mix-up. If another patient from the same day fits this blood, it says so, and both patients can be checked again.</p>
          </div>
        </section>

        <Fingerprint />
        <Numbers />

        <section className="us">
          <div className="us-in">
            <h2>Four steps, and you know how to use it</h2>
            <ol>
              {USE.map(({ icon: Icon, title, text }) => <li key={title}><Icon size={34} strokeWidth={1.5} aria-hidden="true" /><h3>{title}</h3><p>{text}</p></li>)}
            </ol>
            <div className="us-actions">
              <GlassButton tone="blood" size="lg" href="#queue">Try it yourself <ArrowRight size={20} aria-hidden="true" /></GlassButton>
              <GlassButton size="lg" href="#manual">Read the user manual</GlassButton>
            </div>
          </div>
        </section>
      </main>
      <footer className="ft">
        <div className="ft-in">
          <p className="ft-big">The right blood, for the right person.</p>
          <p>HemaTrust is a research project. It helps lab staff notice a mix-up. It is not a medical device, and it does not replace a doctor. Asha, Meera and all patients here are made up.</p>
          <nav aria-label="Footer"><a href="#manual">User manual</a><a href="#queue">Open the app</a><a href="#limitations">What it cannot do</a></nav>
          <details>
            <summary>Photo, film and design credits</summary>
            <ul>{CREDITS.map(([name, url]) => <li key={url}><a href={url} target="_blank" rel="noreferrer">{name}</a></li>)}</ul>
          </details>
        </div>
      </footer>
    </div>
  );
};

export default StoryPage;
