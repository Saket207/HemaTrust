"""Export everything the browser demo needs from the Python project (one command).

    python scripts/export_demo_model.py

Writes to frontend/src/demo/data/:
  second-opinion.json   the trees of ml/models/artifacts/second_opinion_hgb.joblib
  thresholds.json       copy of ml/models/artifacts/thresholds.json
  metrics.json          copy of ml/evaluation/results/metrics.json

Run it again after the model is trained again, then check that the browser engine
still gives the same answers as Python:

    node frontend/src/demo/tests/run.mjs

Tree format: one flat list of numbers per tree, four numbers per node, in depth-first
order: [feature, value, right, missing_left]. For a leaf, feature is -1 and value is the leaf value.
Otherwise value is the split limit (go left when x <= limit). The left child is always
the next node, "right" is the index of the right child. missing_left is 1 when a
missing value goes left.
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import joblib
import numpy as np

from ml.engine.decision import THRESHOLDS_FILE
from ml.engine.second_opinion import FEATURE_NAMES, MODEL_FILE

OUT = ROOT / "frontend" / "src" / "demo" / "data"
METRICS_FILE = ROOT / "ml" / "evaluation" / "results" / "metrics.json"
SIZE_LIMIT = 1_500_000


def export_model() -> dict:
    payload = joblib.load(MODEL_FILE)
    if payload["features"] != FEATURE_NAMES:
        raise SystemExit("The model file was trained with other features. Train it again first.")
    model = payload["model"]
    if type(model).__name__ != "HistGradientBoostingClassifier":
        raise SystemExit(f"Cannot export a {type(model).__name__}: only HistGradientBoosting.")
    if list(model.classes_) != [0, 1]:
        raise SystemExit(f"Expected classes 0 and 1, found {model.classes_}")
    if getattr(model, "is_categorical_", None) is not None and np.any(model.is_categorical_):
        raise SystemExit("Categorical features are not supported by the browser engine.")

    trees: list[list[float]] = []
    for iteration in model._predictors:
        if len(iteration) != 1:
            raise SystemExit("Only a two-class model can be exported.")
        flat: list[float] = []
        for i, node in enumerate(iteration[0].nodes):
            if node["is_leaf"]:
                flat += [-1, float(node["value"]), 0, 0]
                continue
            limit = float(node["num_threshold"])
            if int(node["left"]) != i + 1:
                raise SystemExit("Unexpected tree order: the left child is not the next node.")
            if not math.isfinite(limit):
                limit = math.copysign(1e308, limit)
            flat += [
                int(node["feature_idx"]),
                limit,
                int(node["right"]),
                int(node["missing_go_to_left"]),
            ]
        trees.append(flat)
    return {
        "version": str(payload["version"]),
        "threshold": float(payload["threshold"]),
        "features": FEATURE_NAMES,
        "baseline": float(np.ravel(model._baseline_prediction)[0]),
        "trees": trees,
    }


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    text = json.dumps(export_model(), separators=(",", ":"))
    (OUT / "second-opinion.json").write_text(text, encoding="utf-8", newline="\n")
    for src, name in ((THRESHOLDS_FILE, "thresholds.json"), (METRICS_FILE, "metrics.json")):
        data = json.loads(src.read_text(encoding="utf-8"))
        (OUT / name).write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(f"second-opinion.json: {len(text) / 1000:.0f} kB")
    if len(text) > SIZE_LIMIT:
        print("WARNING: the model file is larger than 1.5 MB, the demo page will load slowly.")
    print(f"Written to {OUT}")


if __name__ == "__main__":
    main()
