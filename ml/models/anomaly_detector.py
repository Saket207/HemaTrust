"""Isolation Forest anomaly detection wrapper for Complete Blood Count verification.

Learns normal multidimensional biological consistency and scores incoming samples
from 0.0 (extreme anomaly / WBIT swap) to 100.0 (high biological consistency).
"""

from dataclasses import dataclass
from pathlib import Path

import joblib
import numpy as np
from sklearn.ensemble import IsolationForest
from sklearn.preprocessing import RobustScaler

from ml.features.extractor import ExtractedFeatures


@dataclass
class AnomalyDetectionResult:
    score: float  # 0.0 to 100.0 (100 = highly consistent with normal biology)
    is_anomaly: bool  # True if below decision threshold
    raw_anomaly_score: float  # Raw decision function output (-0.5 to +0.5)
    model_version: str


class CBCAnomalyDetector:
    """Wrapper around Isolation Forest anomaly detector with calibration and scaling."""

    def __init__(
        self,
        model_version: str = "iforest_v1",
        n_estimators: int = 150,
        contamination: float = 0.05,
        random_state: int = 42,
    ) -> None:
        self.model_version = model_version
        self.scaler = RobustScaler()
        self.model = IsolationForest(
            n_estimators=n_estimators,
            contamination=contamination,
            random_state=random_state,
            n_jobs=-1,
        )
        self.is_fitted = False
        # Calibrated min/max reference bounds for score normalization
        self.score_min = -0.35
        self.score_max = 0.25

    def fit(self, X: np.ndarray) -> "CBCAnomalyDetector":
        """Fit scaler and Isolation Forest on training feature matrix."""
        X_scaled = self.scaler.fit_transform(X)
        self.model.fit(X_scaled)
        self.is_fitted = True

        # Compute empirical bounds for calibrated 0-100 scaling
        raw_scores = self.model.decision_function(X_scaled)
        self.score_min = float(np.percentile(raw_scores, 0.5)) - 0.10
        self.score_max = float(np.percentile(raw_scores, 99.5))
        return self

    def predict(self, features: ExtractedFeatures) -> AnomalyDetectionResult:
        """Predict anomaly score for an extracted feature object."""
        if not self.is_fitted:
            # Fallback if model not yet trained: heuristic mapping based on Z-score norms
            z_norm = features.overall_z_norm
            heuristic_score = max(0.0, min(100.0, 100.0 - (z_norm * 15.0)))
            return AnomalyDetectionResult(
                score=round(heuristic_score, 1),
                is_anomaly=heuristic_score < 50.0,
                raw_anomaly_score=0.0,
                model_version="heuristic_unfitted",
            )

        vec = features.to_ml_vector().reshape(1, -1)
        vec_scaled = self.scaler.transform(vec)
        raw_score = float(self.model.decision_function(vec_scaled)[0])

        # Normalize raw decision function score to 0.0 - 100.0
        normalized = (raw_score - self.score_min) / (self.score_max - self.score_min)
        calibrated_score = float(np.clip(normalized * 100.0, 0.0, 100.0))

        # Prediction: -1 is outlier/anomaly, 1 is inlier
        raw_pred = self.model.predict(vec_scaled)[0]
        is_anomaly = raw_pred == -1 or calibrated_score < 45.0

        return AnomalyDetectionResult(
            score=round(calibrated_score, 1),
            is_anomaly=is_anomaly,
            raw_anomaly_score=round(raw_score, 4),
            model_version=self.model_version,
        )

    def save(self, filepath: Path) -> None:
        """Save model artifact and scaler to disk."""
        filepath.parent.mkdir(parents=True, exist_ok=True)
        payload = {
            "model_version": self.model_version,
            "scaler": self.scaler,
            "model": self.model,
            "score_min": self.score_min,
            "score_max": self.score_max,
            "is_fitted": self.is_fitted,
        }
        joblib.dump(payload, filepath)

    @classmethod
    def load(cls, filepath: Path) -> "CBCAnomalyDetector":
        """Load detector from saved disk artifact."""
        payload = joblib.load(filepath)
        detector = cls(model_version=payload["model_version"])
        detector.scaler = payload["scaler"]
        detector.model = payload["model"]
        detector.score_min = payload["score_min"]
        detector.score_max = payload["score_max"]
        detector.is_fitted = payload["is_fitted"]
        return detector
