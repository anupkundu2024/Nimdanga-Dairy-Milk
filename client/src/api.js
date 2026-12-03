import axios from 'axios';
export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api',
  withCredentials: true,
  timeout: 30000,
});
let csrfToken = '';
export function setCsrf(value) {
  csrfToken = value || '';
}
api.interceptors.request.use((config) => {
  if (csrfToken && !['get', 'head', 'options'].includes(config.method))
    config.headers['X-CSRF-Token'] = csrfToken;
  return config;
});
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (
      error.response?.status === 401 &&
      !error.config?.url?.startsWith('/auth/')
    )
      window.dispatchEvent(new Event('dairy-session-ended'));
    return Promise.reject(error);
  },
);
export const errorText = (error) =>
  error?.response?.data?.message ||
  error?.response?.data?.error ||
  error?.message ||
  'Please try again.';
export const today = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(
    new Date(),
  );
export const dateText = (d) =>
  d ? d.slice(0, 10).split('-').reverse().join('/') : '—';
export const money = (n) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
    minimumFractionDigits: 0,
  }).format(Number(n || 0));
export const number = (n) =>
  new Intl.NumberFormat('en-IN', { maximumFractionDigits: 3 }).format(
    Number(n || 0),
  );
