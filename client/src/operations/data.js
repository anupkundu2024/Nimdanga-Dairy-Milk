import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';

export const methods = ['Cash', 'UPI', 'Bank Transfer', 'Other'];
export const shifts = ['morning', 'evening'];
export const today = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
export const dateLabel = (value) =>
  /^\d{4}-\d{2}-\d{2}/.test(value || '')
    ? value.slice(0, 10).split('-').reverse().join('/')
    : '—';
export const money = (value) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
  }).format(Number(value) || 0);
export const litres = (value) =>
  new Intl.NumberFormat('en-IN', { maximumFractionDigits: 3 }).format(
    Number(value) || 0,
  ) + ' L';
export const titleCase = (value) =>
  value ? String(value).charAt(0).toUpperCase() + String(value).slice(1) : '—';
export const idOf = (row) => row?.id || row?._id;
export const trimData = (values) =>
  Object.fromEntries(
    Object.entries(values).filter(
      ([, v]) => v !== '' && v !== null && v !== undefined,
    ),
  );
export const errorText = (error) =>
  error?.response?.data?.message ||
  error?.response?.data?.error?.message ||
  (typeof error?.response?.data?.error === 'string' &&
    error.response.data.error) ||
  error?.message ||
  'Please try again.';
export function useResource(path, params = {}, enabled = true) {
  const [version, setVersion] = useState(0);
  const [state, setState] = useState({ data: null, error: '', loading: true });
  const query = JSON.stringify(trimData(params));
  useEffect(() => {
    if (!enabled) {
      setState({ data: null, error: '', loading: false });
      return;
    }
    const controller = new AbortController();
    setState({ data: null, error: '', loading: true });
    api
      .get(path, { params: JSON.parse(query), signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted)
          setState({ data, error: '', loading: false });
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setState({ data: null, error: errorText(error), loading: false });
      });
    return () => controller.abort();
  }, [path, query, enabled, version]);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return {
    ...state,
    reload,
    rows: Array.isArray(state.data) ? state.data : [],
  };
}

export function dateRange(period) {
  const to = today();
  const start = new Date(to + 'T12:00:00Z');
  if (period === 'week')
    start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  if (period === 'month') start.setUTCDate(1);
  if (period === 'year') start.setUTCMonth(0, 1);
  return { from: start.toISOString().slice(0, 10), to };
}
