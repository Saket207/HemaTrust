import {
  AuditRecordItem,
  CaseDetailData,
  OutsideConfirmMethod,
  OutsideReport,
  OutsideReportInput,
  ReconciliationResult,
  ThresholdConfig,
  UserProfile,
  UserRole,
  VerificationQueueItem,
} from '../types';
import { IS_DEMO } from '../demo/isDemo';

const API_BASE = '/api/v1';

// Normal build: ask the server. Demo build: answer inside the browser, no network.
const rawFetch = IS_DEMO
  ? async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> =>
      (await import('../demo/server')).handleDemoRequest(String(input), init)
  : window.fetch.bind(window);

// Any 401 from the API means the session is gone: sign the user out.
let unauthorizedHook: (() => void) | null = null;
const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const res = await rawFetch(input, init);
  if (res.status === 401 && !String(input).includes('/auth/login') && unauthorizedHook) unauthorizedHook();
  return res;
};

const TOKEN_KEY = 'hematrust.session';

// A sandboxed page may not use sessionStorage at all. Then the login lasts until reload.
const tokenStore = {
  read(): string | null {
    try { return sessionStorage.getItem(TOKEN_KEY); } catch { return null; }
  },
  write(token: string | null) {
    try {
      if (token) sessionStorage.setItem(TOKEN_KEY, token);
      else sessionStorage.removeItem(TOKEN_KEY);
    } catch { /* storage blocked: keep the token in memory only */ }
  },
};

class ApiService {
  // The login token lives only in this browser tab (sessionStorage) and is
  // cleared on sign-out or when the server says the session expired.
  private token: string | null = tokenStore.read();

  setUnauthorizedHandler(handler: () => void) {
    unauthorizedHook = () => {
      this.logout();
      handler();
    };
  }

  hasSession(): boolean {
    return !!this.token;
  }

  logout() {
    this.token = null;
    tokenStore.write(null);
  }

  private getHeaders(): HeadersInit {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.token) h['Authorization'] = `Bearer ${this.token}`;
    return h;
  }

  async login(username: string, password: string, walletAddress?: string): Promise<{ access_token: string; user: UserProfile }> {
    const res = await fetch(`${API_BASE}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password, wallet_address: walletAddress || undefined }),
    });
    if (!res.ok) {
      let msg = 'Login failed';
      try { msg = (await res.json()).detail || msg; } catch { /* keep default */ }
      throw new Error(msg);
    }
    const data = await res.json();
    this.token = data.access_token;
    tokenStore.write(data.access_token);
    return data;
  }

  /** Demo build only: sign in with a role and no password. */
  async enterDemo(role: UserRole): Promise<{ access_token: string; user: UserProfile }> {
    if (!IS_DEMO) throw new Error('Demo sign-in works only in the demo version of this site.');
    const res = await fetch(`${API_BASE}/auth/demo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role }),
    });
    if (!res.ok) throw new Error(await res.text());
    const data = await res.json();
    this.token = data.access_token;
    tokenStore.write(data.access_token);
    return data;
  }

  async getCurrentUser(): Promise<UserProfile> {
    const res = await fetch(`${API_BASE}/auth/me`, {
      headers: this.getHeaders(),
    });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  }

  async getLiveOutcomes(): Promise<any> {
    const res = await fetch(`${API_BASE}/ml/live`, { headers: this.getHeaders() });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  }

  async retryPendingAnchors(): Promise<{ tried: number; confirmed: number }> {
    const res = await fetch(`${API_BASE}/audit/retry-pending`, { method: 'POST', headers: this.getHeaders() });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  }

  async getQueue(
    unreviewedOnly: boolean = false,
    dataSource: 'ALL' | 'LIVE' | 'DEMO' = 'ALL'
  ): Promise<VerificationQueueItem[]> {
    const res = await fetch(
      `${API_BASE}/verification/queue?unreviewed_only=${unreviewedOnly}&data_source=${dataSource}`,
      {
        headers: this.getHeaders(),
      }
    );
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  }

  async createPatient(data: {
    /** Leave out: the server gives the next free number */
    mrn?: string;
    date_of_birth: string;
    sex: string;
    source: string;
  }): Promise<any> {
    const res = await fetch(`${API_BASE}/patients/`, {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  }

  async listPatients(search?: string, page: number = 1, pageSize: number = 50): Promise<{ items: any[]; total: number }> {
    const url = search
      ? `${API_BASE}/patients/?search=${encodeURIComponent(search)}&page=${page}&page_size=${pageSize}`
      : `${API_BASE}/patients/?page=${page}&page_size=${pageSize}`;
    const res = await fetch(url, {
      headers: this.getHeaders(),
    });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  }

  async ingestAndVerifySample(data: any): Promise<{ report: any; verification: any }> {
    const res = await fetch(`${API_BASE}/cbc-reports/ingest-and-verify`, {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  }

  /** Add an old blood count from another lab. It can raise a warning, but it never clears a tube. */
  async addOutsideReport(data: OutsideReportInput): Promise<OutsideReport> {
    const res = await fetch(`${API_BASE}/outside-reports/`, {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  }

  async listOutsideReports(patientId: string): Promise<OutsideReport[]> {
    const res = await fetch(`${API_BASE}/outside-reports/patient/${patientId}`, { headers: this.getHeaders() });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  }

  /** A second person checks the report with the other lab. The person who added it is refused. */
  async confirmOutsideReport(
    reportId: string,
    data: { decision: 'CONFIRMED' | 'REJECTED'; method?: OutsideConfirmMethod }
  ): Promise<OutsideReport> {
    const res = await fetch(`${API_BASE}/outside-reports/${reportId}/confirm`, {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  }

  async clearDemoData(): Promise<{ status: string; demo_patients_deleted: number }> {
    const res = await fetch(`${API_BASE}/dev/clear-demo`, {
      method: 'POST',
      headers: this.getHeaders(),
    });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  }

  async getCaseDetail(verificationId: string): Promise<CaseDetailData> {
    const res = await fetch(`${API_BASE}/verification/${verificationId}/case-detail`, {
      headers: this.getHeaders(),
    });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  }

  async submitReviewerAction(
    verificationId: string,
    action: 'APPROVE' | 'FLAG_FOR_REVIEW' | 'REJECT' | 'OVERRIDE',
    reason: string,
    actorAddress?: string
  ): Promise<any> {
    const res = await fetch(`${API_BASE}/verification/${verificationId}/action`, {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify({ action, reason, actor_address: actorAddress }),
    });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  }

  async getAuditRecords(): Promise<AuditRecordItem[]> {
    const res = await fetch(`${API_BASE}/audit/records`, {
      headers: this.getHeaders(),
    });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  }

  async reconcileAuditRecord(auditId: string): Promise<ReconciliationResult> {
    const res = await fetch(`${API_BASE}/audit/${auditId}/reconcile`, {
      method: 'POST',
      headers: this.getHeaders(),
    });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  }

  async anchorAuditRecord(
    auditId: string,
    receiptData: {
      tx_hash: string;
      block_number: number;
      actor_address?: string;
      network?: string;
      contract_address?: string;
    }
  ): Promise<AuditRecordItem> {
    const res = await fetch(`${API_BASE}/audit/${auditId}/anchor`, {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify(receiptData),
    });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  }

  async simulateTampering(auditId: string): Promise<{
    audit_id: string;
    event_id_hex: string;
    original_hash: string;
    tampered_hash: string;
    status: string;
    message: string;
  }> {
    const res = await fetch(`${API_BASE}/audit/${auditId}/tamper-simulate`, {
      method: 'POST',
      headers: this.getHeaders(),
    });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  }

  async recordMismatchEvent(
    auditId: string,
    payload: {
      on_chain_hash: string;
      calculated_hash: string;
      notes?: string;
    }
  ): Promise<AuditRecordItem> {
    const res = await fetch(`${API_BASE}/audit/${auditId}/record-mismatch`, {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify({ audit_id: auditId, ...payload }),
    });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  }

  async getThresholds(): Promise<ThresholdConfig> {
    const res = await fetch(`${API_BASE}/config/thresholds`, {
      headers: this.getHeaders(),
    });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  }

  async updateThresholds(config: ThresholdConfig): Promise<ThresholdConfig> {
    const res = await fetch(`${API_BASE}/config/thresholds`, {
      method: 'PUT',
      headers: this.getHeaders(),
      body: JSON.stringify(config),
    });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  }

  async getHealth(): Promise<{ status: string; version: string; environment: string }> {
    const res = await fetch('/health');
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  }

  async listDemoScenarios(): Promise<any[]> {
    const res = await fetch(`${API_BASE}/demo/scenarios`, {
      headers: this.getHeaders(),
    });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  }

  async runDemoScenario(scenarioId: string): Promise<any> {
    const res = await fetch(`${API_BASE}/demo/run/${scenarioId}`, {
      method: 'POST',
      headers: this.getHeaders(),
    });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  }

  async getModelMetrics(): Promise<any> {
    const res = await fetch(`${API_BASE}/ml/metrics`, {
      headers: this.getHeaders(),
    });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  }

  async getModelDrift(): Promise<any[]> {
    const res = await fetch(`${API_BASE}/ml/drift`, {
      headers: this.getHeaders(),
    });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  }
}

export const api = new ApiService();
