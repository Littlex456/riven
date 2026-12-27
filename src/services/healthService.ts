import { apiRequest } from '../lib/api/client';

export interface ApiHealthResponse {
  ok: boolean;
  service: string;
  timestamp: string;
  capabilities: {
    geminiServerConfigured: boolean;
    firebaseAppletConfigPresent: boolean;
    firebaseProjectId: string | null;
    firestoreDatabaseId: string | null;
    realtimeDatabaseConfigured: boolean;
    appCheckConfigured: boolean;
  };
}

export function fetchServerHealth(): Promise<ApiHealthResponse> {
  return apiRequest<ApiHealthResponse>('/api/health');
}
