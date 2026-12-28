"""Command-line interface for synthetic CBC data generation."""

import argparse
from pathlib import Path

from ml.synthetic_data.generator import generate_full_dataset, save_dataset_to_disk


def main() -> None:
    parser = argparse.ArgumentParser(description="HemaTrust Synthetic Data Generator")
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=Path("ml/generated"),
        help="Directory to save generated datasets (default: ml/generated)",
    )
    parser.add_argument(
        "--seed",
        type=int,
        default=42,
        help="Random seed for reproducibility (default: 42)",
    )
    args = parser.parse_args()

    print(f"Generating synthetic dataset with seed={args.seed}...")
    dataset = generate_full_dataset(seed=args.seed)
    paths = save_dataset_to_disk(dataset, args.output_dir)

    print("\nDataset generation complete!")
    print(f"Total Patients: {dataset['manifest']['total_patients']}")
    print(f"Total Reports:  {dataset['manifest']['total_reports']}")
    print(f"WBIT Swaps:     {dataset['manifest']['wbit_swap_count']}")
    print("\nFiles written:")
    for key, p in paths.items():
        print(f" - {key}: {p}")


if __name__ == "__main__":
    main()
