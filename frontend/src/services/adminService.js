import apiClient from './apiClient';

/**
 * Fetches users directly from MongoDB backend via /api/admin/users.
 * Always relies on live backend data (no mock or localStorage fallback).
 */
export const getAdminUsers = async ({ search = '', role = 'all', status = 'all', page = 1, limit = 20 } = {}) => {
  const params = { page, limit };
  const cleanSearch = typeof search === 'string' ? search.trim() : '';
  if (cleanSearch) params.search = cleanSearch;
  if (role && role !== 'all') params.role = role;
  if (status && status !== 'all') params.status = status;

  return apiClient.get('/admin/users', { params });
};

/**
 * Updates a user's RBAC role directly in MongoDB.
 */
export const updateAdminUserRole = async (userId, role) => {
  return apiClient.patch(`/admin/users/${encodeURIComponent(userId)}/role`, { role });
};

/**
 * Updates a user's account lock status ('active' | 'banned') directly in MongoDB.
 */
export const updateAdminUserStatus = async (userId, status) => {
  return apiClient.patch(`/admin/users/${encodeURIComponent(userId)}/status`, { status });
};

/**
 * Fetches password recovery requests queue from MongoDB.
 */
export const getRecoveryRequests = async (status = 'all') => {
  const params = {};
  if (status && status !== 'all') params.status = status;
  return apiClient.get('/admin/recovery-requests', { params });
};

/**
 * Admin sends 1-3 open verification questions with a 24h one-time link to the user's email.
 */
export const sendRecoveryQuestions = async (requestId, payload) => {
  return apiClient.post(`/admin/recovery-requests/${encodeURIComponent(requestId)}/questions`, payload);
};

/**
 * Admin approves and dispatches temporary password to user's email via Brevo.
 */
export const resetRecoveryPassword = async (requestId, payload = {}) => {
  return apiClient.post(`/admin/recovery-requests/${encodeURIComponent(requestId)}/reset`, payload);
};

/**
 * Admin rejects a password recovery request.
 */
export const rejectRecoveryRequest = async (requestId, reason = '') => {
  return apiClient.post(`/admin/recovery-requests/${encodeURIComponent(requestId)}/reject`, { reason });
};

export default {
  getAdminUsers,
  updateAdminUserRole,
  updateAdminUserStatus,
  getRecoveryRequests,
  sendRecoveryQuestions,
  resetRecoveryPassword,
  rejectRecoveryRequest,
};
