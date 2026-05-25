import axios, { AxiosInstance, AxiosError, InternalAxiosRequestConfig, AxiosResponse } from 'axios';

// Dynamically resolve target server address from environment files with explicit local fallback
const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:7860';

/**
 * Strict production-grade Axios instance orchestration.
 */
export const api: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000, // 15-second tracking timeout limit boundary
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  },
});

/**
 * Outbound Request Interceptor Pipeline
 * Optimizes request matrices before shipping out-of-band to edge nodes.
 */
api.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    // Client-side execution isolation check
    if (typeof window !== 'undefined') {
      const accessToken = localStorage.getItem('auth_token_vector');
      if (accessToken && config.headers) {
        config.headers.Authorization = `Bearer ${accessToken}`;
      }
    }
    return config;
  },
  (error: AxiosError) => {
    console.error('[API Outbound Interceptor Disruption]:', error);
    return Promise.reject(error);
  }
);

/**
 * Inbound Response Interceptor Pipeline
 * Gracefully de-serializes telemetry records and catches global server statuses (401, 403, 500).
 */
api.interceptors.response.use(
  (response: AxiosResponse) => {
    return response;
  },
  async (error: AxiosError) => {
    const originalRequest = error.config;
    
    // Catch pipeline authentication drop out cases (Unauthorized)
    if (error.response?.status === 401 && originalRequest) {
      console.warn('[API Network Layer Alert]: 401 Unauthorized detected. Executing safety teardown.');
      
      if (typeof window !== 'undefined') {
        // Clear broken token states out of client context indices
        localStorage.removeItem('auth_token_vector');
        // Route back to authorization gateway if needed
        // window.location.href = '/login';
      }
    }

    // Construct unified tracking signature error models for downstream components
    const normalizedError = {
      message: (error.response?.data as any)?.error || error.message || 'Internal pipeline communication breakdown',
      status: error.response?.status || 500,
      code: error.code || 'ERR_NETWORK_DISRUPTION',
    };

    console.error(`[API Inbound Transaction Failure - ${normalizedError.status}]:`, normalizedError.message);
    return Promise.reject(normalizedError);
  }
);

export default api;
