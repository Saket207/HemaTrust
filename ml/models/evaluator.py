"""Evaluation suite for HemaTrust anomaly detection model.

Reports metrics separately for:
  1. Clean Cases (Normal vs WBIT Swap)
  2. Confound Cases (Transfusions, Pregnancy, Pediatric Growth, Medical Events)
"""

from typing import Any

import numpy as np
from sklearn.metrics import accuracy_score, precision_recall_fscore_support, roc_auc_score

from ml.features.extractor import ExtractedFeatures
from ml.models.anomaly_detector import CBCAnomalyDetector


def evaluate_cohort(
    detector: CBCAnomalyDetector,
    evaluation_samples: list[dict[str, Any]],
) -> dict[str, Any]:
    """Evaluate model on a structured evaluation dataset.

    Each item in evaluation_samples must have:
      - 'features': ExtractedFeatures
      - 'is_anomaly_label': bool (True for WBIT swap or true anomaly)
      - 'scenario_group': 'clean' or 'confound' or 'medical_event'
    """
    clean_true, clean_pred, clean_scores = [], [], []
    confound_true, confound_pred, confound_scores = [], [], []

    for item in evaluation_samples:
        feat: ExtractedFeatures = item["features"]
        label: bool = item["is_anomaly_label"]
        group: str = item.get("scenario_group", "clean")

        res = detector.predict(feat)
        # Anomaly probability / severity is inverted consistency score: (100 - score) / 100
        anomaly_prob = (100.0 - res.score) / 100.0

        if group == "clean":
            clean_true.append(1 if label else 0)
            clean_pred.append(1 if res.is_anomaly else 0)
            clean_scores.append(anomaly_prob)
        else:
            confound_true.append(1 if label else 0)
            confound_pred.append(1 if res.is_anomaly else 0)
            confound_scores.append(anomaly_prob)

    def _compute_metrics(
        y_true: list[int], y_pred: list[int], y_prob: list[float]
    ) -> dict[str, Any]:
        if not y_true:
            return {"sample_count": 0}

        y_true_arr = np.array(y_true)
        y_pred_arr = np.array(y_pred)
        y_prob_arr = np.array(y_prob)

        acc = float(accuracy_score(y_true_arr, y_pred_arr))

        # Precision, Recall, Specificity, FPR
        p, r, f1, _ = precision_recall_fscore_support(
            y_true_arr, y_pred_arr, average="binary", zero_division=0
        )

        tn = int(np.sum((y_true_arr == 0) & (y_pred_arr == 0)))
        fp = int(np.sum((y_true_arr == 0) & (y_pred_arr == 1)))
        fn = int(np.sum((y_true_arr == 1) & (y_pred_arr == 0)))
        tp = int(np.sum((y_true_arr == 1) & (y_pred_arr == 1)))

        specificity = float(tn / (tn + fp)) if (tn + fp) > 0 else 1.0
        fpr = float(fp / (tn + fp)) if (tn + fp) > 0 else 0.0

        # AUROC (if both classes present)
        if len(np.unique(y_true_arr)) > 1:
            auroc = float(roc_auc_score(y_true_arr, y_prob_arr))
        else:
            auroc = None

        return {
            "sample_count": len(y_true),
            "accuracy": round(acc, 4),
            "precision": round(float(p), 4),
            "recall": round(float(r), 4),
            "f1_score": round(float(f1), 4),
            "specificity": round(specificity, 4),
            "false_positive_rate": round(fpr, 4),
            "auroc": round(auroc, 4) if auroc is not None else "N/A (single class)",
            "confusion_matrix": {"tp": tp, "fp": fp, "tn": tn, "fn": fn},
        }

    return {
        "clean_cohort_metrics": _compute_metrics(clean_true, clean_pred, clean_scores),
        "confound_cohort_metrics": _compute_metrics(confound_true, confound_pred, confound_scores),
    }
