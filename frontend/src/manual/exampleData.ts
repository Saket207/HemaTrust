/**
 * The worked example in the user manual. The patient is made up. The results are not typed in:
 * they were printed by the real engine (ml/engine: build_person_model, score_identity, SecondOpinion, decide)
 * with the limits in ml/models/artifacts/thresholds.json (ml.evaluation.run seed=7 n_patients=72000 2026-12-28).
 * If the engine or its limits change, run the same values again and replace this file.
 */
export const WORKED_EXAMPLE = {
  earlier: [
    { at: '2026-03-02', hemoglobin: 13.4, rbc: 4.55, mcv: 88.4, mch: 29.5, rdw: 13.1, wbc: 6.4, platelets: 246 },
    { at: '2026-06-08', hemoglobin: 13.6, rbc: 4.6, mcv: 88.9, mch: 29.6, rdw: 13.0, wbc: 7.1, platelets: 238 },
    { at: '2026-09-14', hemoglobin: 13.3, rbc: 4.52, mcv: 88.1, mch: 29.4, rdw: 13.2, wbc: 6.0, platelets: 251 }
  ],
  day: '2026-11-16',
  limits: { review: 4.0, lock: 6.83, secondOpinion: 0.245796 },
  runs: {
    own: {
      routing: 'PROCEED',
      log10Lr: -4.351,
      wrongBloodChance: 0.0,
      secondOpinion: 0.0,
      fingerprint: '0x6c88572a5826cc23d723ebe5413939ba1e9effc090da865be67e653534d2427f',
      values: {
        hemoglobin: { today: 13.6, low: 12.638, high: 14.243, log10Lr: -0.7 },
        rbc: { today: 4.6, low: 4.245, high: 4.881, log10Lr: -0.64 },
        mcv: { today: 88.8, low: 86.253, high: 90.64, log10Lr: -0.8 },
        mch: { today: 29.6, low: 28.654, high: 30.34, log10Lr: -0.82 },
        rdw: { today: 13.0, low: 12.358, high: 13.916, log10Lr: -0.73 },
        wbc: { today: 7.0, low: 4.983, high: 8.271, log10Lr: -0.43 },
        platelets: { today: 239, low: 207.289, high: 291.252, log10Lr: -0.65 }
      }
    },
    swapped: {
      routing: 'FLAG_FOR_REVIEW',
      log10Lr: 3.655,
      wrongBloodChance: 0.693103,
      secondOpinion: 0.9981,
      fingerprint: '0xf2f2883c5f00d65121abbbf4731162fc7588cbb3afb79b5b68c04ef684f069af',
      values: {
        hemoglobin: { today: 15.6, low: 12.638, high: 14.243, log10Lr: 4.54 },
        rbc: { today: 4.86, low: 4.245, high: 4.881, log10Lr: 0.06 },
        mcv: { today: 97.5, low: 86.253, high: 90.64, log10Lr: 12.33 },
        mch: { today: 32.1, low: 28.654, high: 30.34, log10Lr: 6.64 },
        rdw: { today: 14.2, low: 12.358, high: 13.916, log10Lr: 0.87 },
        wbc: { today: 8.8, low: 4.983, high: 8.271, log10Lr: 0.79 },
        platelets: { today: 196, low: 207.289, high: 291.252, log10Lr: 0.78 }
      }
    }
  }
} as const;
