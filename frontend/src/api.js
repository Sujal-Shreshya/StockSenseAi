import axios from 'axios';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
const client = axios.create({ baseURL: '/api', timeout: 40_000, withCredentials: true, headers: { 'Content-Type': 'application/json' } });
export async function api(path, method = 'GET', body) {
    try {
        const response = await client.request({ url: path, method, data: body });
        return response.data;
    }
    catch (error) {
        const message = error.response?.data?.message ?? (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT' ? 'StockSense took too long to respond. Please try again.' : error.response ? `Request failed (${error.response.status})` : 'Could not reach StockSense. Check the API and database connection.');
        throw new Error(message);
    }
}
export function useGet(path, every = 0) {
    return useQuery({ queryKey: [path], queryFn: () => api(path), refetchInterval: every || false });
}
export function useAct() {
    const cache = useQueryClient();
    return useMutation({
        mutationFn: ([path, method = 'POST', body]) => api(path, method, body),
        onSuccess: () => cache.invalidateQueries(),
        onError: (error) => toast.error(error.message),
    });
}
export const currency = (value, code = 'USD') => new Intl.NumberFormat('en-US', { style: 'currency', currency: code, maximumFractionDigits: 2 }).format(value);
export const n = (value, digits = 2) => Number(value).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
export const compact = (value) => new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
export const pct = (value) => `${value > 0 ? '+' : ''}${n(value)}%`;
