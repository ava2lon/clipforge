import axios from 'axios';

// Dynamically resolve target server address from environment files
const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:7860';

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 30000, // 30s timeout line matching deep pipeline wait profiles
});

// Example function to dispatch ingestion data downstream
export const triggerClipIngestion = async (jobData: { job_id: string; video_url: string }) => {
  try {
    const response = await apiClient.post('/api/v1/clips/upload', jobData);
    return response.data;
  } catch (error) {
    console.error("Data pipeline connectivity dropped:", error);
    throw error;
  }
};
