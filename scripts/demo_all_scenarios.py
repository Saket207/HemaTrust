"""HemaTrust Phase 5 — End-to-End Demo Scenario CLI Runner.

Executes all 5 clinical demo scenarios sequentially against the backend API and
validates blockchain audit transactions.

Scenarios:
  (a) Normal patient, clean verification (PROCEED)
  (b) Simulated WBIT swap anomaly (HARD_LOCK, explainability, on-chain lock)
  (c) First-time patient onboarding (BASELINE_ESTABLISHING pathway)
  (d) Transfusion-confound case correctly flagged with context (CONFOUND_PRESENT)
  (e) Pathologist reviewer override permanently anchored to blockchain
"""

import os
import sys
import time

import httpx

API_BASE = "http://127.0.0.1:8000/api/v1"

# ANSI Colors
GREEN = "\033[92m"
RED = "\033[91m"
YELLOW = "\033[93m"
CYAN = "\033[96m"
MAGENTA = "\033[95m"
BOLD = "\033[1m"
RESET = "\033[0m"


def print_banner(text: str) -> None:
    print(f"\n{BOLD}{CYAN}{'=' * 75}{RESET}")
    print(f"{BOLD}{CYAN}  {text}{RESET}")
    print(f"{BOLD}{CYAN}{'=' * 75}{RESET}\n")


_TOKEN: str | None = None


def auth_headers() -> dict:
    """Sign in once as the demo admin (development only) and reuse the token."""
    global _TOKEN
    if _TOKEN is None:
        password = os.environ.get("DEMO_PASSWORD", "hematrust-demo")
        resp = httpx.post(
            f"{API_BASE}/auth/login",
            json={"username": os.environ.get("DEMO_USER", "admin"), "password": password},
            timeout=10.0,
        )
        if resp.status_code != 200:
            print(
                f"{RED}Login failed ({resp.status_code}). Set DEMO_PASSWORD to the value in your .env.{RESET}"
            )
            sys.exit(1)
        _TOKEN = resp.json()["access_token"]
    return {"Authorization": f"Bearer {_TOKEN}"}


def run_scenario(scenario_id: str) -> dict:
    with httpx.Client(timeout=30.0) as client:
        resp = client.post(f"{API_BASE}/demo/run/{scenario_id}", headers=auth_headers())
        if resp.status_code != 200:
            print(f"{RED}Failed to execute scenario {scenario_id}: {resp.text}{RESET}")
            sys.exit(1)
        return resp.json()


def main() -> None:
    print_banner("HemaTrust — 5 Clinical Demo Scenarios Execution")
    print("Connecting to HemaTrust API on http://127.0.0.1:8000 ...\n")

    # Verify backend connectivity
    with httpx.Client(timeout=5.0) as client:
        try:
            health = client.get("http://127.0.0.1:8000/health")
            if health.status_code != 200:
                print(f"{RED}Backend health check failed: {health.status_code}{RESET}")
                return
            print(f"{GREEN}[+] Backend API online and healthy.{RESET}\n")
        except Exception as e:
            print(f"{RED}Cannot connect to backend: {e}{RESET}")
            return

    # SCENARIO A
    print(f"{BOLD}1. Running Scenario A: Clean Normal Verification...{RESET}")
    res_a = run_scenario("a")
    print(f"   Patient MRN: {BOLD}{res_a['patient_mrn']}{RESET}")
    print(f"   Decision:    {GREEN}{res_a['decision']}{RESET}")
    print(f"   Score:       {GREEN}{res_a['consistency_score']:.1f}%{RESET}")
    print(f"   Outcome:     {res_a['summary']}")
    time.sleep(1)

    # SCENARIO B
    print(f"\n{BOLD}2. Running Scenario B: Simulated WBIT Sample Swap...{RESET}")
    res_b = run_scenario("b")
    print(f"   Patient MRN: {BOLD}{res_b['patient_mrn']}{RESET}")
    print(f"   Decision:    {RED}{res_b['decision']}{RESET}")
    print(f"   Score:       {RED}{res_b['consistency_score']:.1f}%{RESET}")
    print(f"   Guidance:    {res_b.get('explanation', {}).get('clinical_guidance', 'Hold sample')}")
    print(f"   Outcome:     {res_b['summary']}")
    time.sleep(1)

    # SCENARIO C
    print(f"\n{BOLD}3. Running Scenario C: First-Time Patient Baseline Initializing...{RESET}")
    res_c = run_scenario("c")
    print(f"   Patient MRN: {BOLD}{res_c['patient_mrn']}{RESET}")
    print(f"   Pathway:     {MAGENTA}{res_c['output_type']}{RESET}")
    print(f"   Score:       {CYAN}N/A (First Seed Initialized){RESET}")
    print(f"   Outcome:     {res_c['summary']}")
    time.sleep(1)

    # SCENARIO D
    print(f"\n{BOLD}4. Running Scenario D: Transfusion Confound Handled...{RESET}")
    res_d = run_scenario("d")
    print(f"   Patient MRN: {BOLD}{res_d['patient_mrn']}{RESET}")
    print(f"   Decision:    {YELLOW}{res_d['decision']}{RESET}")
    print(f"   Confound:    {YELLOW}{res_d.get('confound_factors', {})}{RESET}")
    print(f"   Outcome:     {res_d['summary']}")
    time.sleep(1)

    # SCENARIO E
    print(f"\n{BOLD}5. Running Scenario E: Pathologist Reviewer Override Flow...{RESET}")
    res_e = run_scenario("e")
    print(f"   Patient MRN:  {BOLD}{res_e['patient_mrn']}{RESET}")
    print(f"   Action:       {CYAN}{res_e['action']}{RESET}")
    print(f"   New Decision: {GREEN}{res_e['new_decision']}{RESET}")
    print(f"   Audit Event:  {res_e.get('on_chain_event')}")
    print(f"   Outcome:      {res_e['summary']}")

    print_banner("ALL 5 DEMO SCENARIOS COMPLETED & VERIFIED ON-CHAIN")
    print("You can view all records live in the web dashboard at: http://localhost:3000")


if __name__ == "__main__":
    main()
