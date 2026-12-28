import type { ValueKey } from '../utils/bloodValues';

/** Chapter 2: one plain line for every word a visitor will meet. */
export const WORDS: { id: string; word: string; full: string; line: string; value?: ValueKey }[] = [
  { id: 'cbc', word: 'CBC', full: 'Complete blood count', line: 'The most common blood test. A machine counts and measures the cells and prints the seven values below.' },
  { id: 'hgb', word: 'Hgb', full: 'Hemoglobin', line: 'The red stuff that carries oxygen. Falls after bleeding, rises after a transfusion.', value: 'hemoglobin' },
  { id: 'rbc', word: 'RBC', full: 'Red cell count', line: 'How many red cells there are in a tiny drop. Moves up and down together with hemoglobin.', value: 'rbc' },
  { id: 'mcv', word: 'MCV', full: 'Red cell size', line: 'How big the red cells are. Red cells live about 120 days, so their size changes slowly. The best clue we have.', value: 'mcv' },
  { id: 'mch', word: 'MCH', full: 'Hemoglobin per cell', line: 'How much hemoglobin one red cell holds. Also changes slowly.', value: 'mch' },
  { id: 'rdw', word: 'RDW', full: 'Red cell size spread', line: 'Are the red cells all one size, or mixed? Mixed blood gives a bigger number.', value: 'rdw' },
  { id: 'wbc', word: 'WBC', full: 'White cell count', line: 'The cells that fight infection. Can jump in a day, so it is a weak clue.', value: 'wbc' },
  { id: 'plt', word: 'PLT', full: 'Platelets', line: 'Tiny pieces that stop bleeding. Also change fast, so also a weak clue.', value: 'platelets' },
  { id: 'swap', word: 'Swap', full: 'Wrong blood in tube (WBIT)', line: "The blood in the tube is not from the person on the label. The numbers are right, but they belong to someone else." },
  { id: 'baseline', word: 'Baseline', full: 'What is normal for this one person', line: "The narrow band where a patient's own earlier results lie. Everyone has a different one." },
  { id: 'ratio', word: 'Likelihood ratio', full: 'How many times more likely', line: 'Weighs two stories against each other: "same person" and "someone else". 1,000 means someone else is 1,000 times more likely.' },
  { id: 'hash', word: 'Hash', full: 'A fingerprint of a record', line: 'A short code made from a text. Change one letter of the text and the whole code changes.' },
];
