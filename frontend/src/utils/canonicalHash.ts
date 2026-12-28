/**
 * Deterministic Canonicalization and Cryptographic Hashing for HemaTrust Audit Layer (Frontend).
 * 
 * Implements RFC 8785 (JSON Canonicalization Scheme):
 * 1. Deterministic recursive key sorting
 * 2. Deterministic whitespace (no trailing spaces, standard colon/comma separators)
 * 3. ISO 8601 UTC timestamp format (YYYY-MM-DDTHH:MM:SSZ)
 * 4. Zero PII or sensitive patient medical values
 * 5. Returns standard EVM bytes32 format (0x prefixed 64-hex chars)
 */

import { ethers } from 'ethers';

export function canonicalizeJson(obj: any): string {
  if (obj === null || obj === undefined) {
    return 'null';
  }
  if (typeof obj === 'number' || typeof obj === 'boolean') {
    return JSON.stringify(obj);
  }
  if (typeof obj === 'string') {
    return JSON.stringify(obj);
  }
  if (Array.isArray(obj)) {
    const items = obj.map((item) => canonicalizeJson(item));
    return `[${items.join(',')}]`;
  }
  if (typeof obj === 'object') {
    const keys = Object.keys(obj).sort();
    const entries = keys.map((key) => {
      return `${JSON.stringify(key)}:${canonicalizeJson(obj[key])}`;
    });
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(obj);
}

export function computeSha256(canonicalString: string): string {
  const bytes = ethers.toUtf8Bytes(canonicalString);
  return ethers.sha256(bytes);
}

export function buildFrontendCanonicalPayload(params: {
  sample_ref: string;
  event_type: string;
  pathway: string;
  model_version: string;
  score: number | null;
  has_score: boolean;
  timestamp: string | Date;
  actor_role: string;
  parameter_summary?: Record<string, { delta?: number | null; percent_change?: number | null; z_score?: number | null }> | null;
  notes?: string | null;
}): { payload: Record<string, any>; canonicalJson: string; hash: string } {
  let tsStr: string;
  if (params.timestamp instanceof Date) {
    tsStr = params.timestamp.toISOString().replace(/\.\d{3}Z$/, 'Z');
  } else {
    try {
      const d = new Date(params.timestamp);
      tsStr = d.toISOString().replace(/\.\d{3}Z$/, 'Z');
    } catch {
      tsStr = String(params.timestamp);
    }
  }

  const sanitizedSummary: Record<string, { delta: number | null; percent_change: number | null; z_score: number | null }> = {};
  if (params.parameter_summary) {
    const sortedKeys = Object.keys(params.parameter_summary).sort();
    for (const key of sortedKeys) {
      const stats = params.parameter_summary[key];
      sanitizedSummary[key] = {
        delta: stats.delta !== undefined && stats.delta !== null ? Math.round(stats.delta * 10000) / 10000 : null,
        percent_change: stats.percent_change !== undefined && stats.percent_change !== null ? Math.round(stats.percent_change * 10000) / 10000 : null,
        z_score: stats.z_score !== undefined && stats.z_score !== null ? Math.round(stats.z_score * 10000) / 10000 : null,
      };
    }
  }

  const payload: Record<string, any> = {
    actor_role: params.actor_role,
    event_type: params.event_type,
    has_score: params.has_score,
    model_version: params.model_version,
    notes: params.notes || '',
    parameter_summary: sanitizedSummary,
    pathway: params.pathway,
    sample_ref: params.sample_ref,
    score: params.has_score && params.score !== null && params.score !== undefined ? Math.round(params.score * 100) / 100 : null,
    timestamp: tsStr,
  };

  const canonicalJson = canonicalizeJson(payload);
  const hash = computeSha256(canonicalJson);

  return { payload, canonicalJson, hash };
}
