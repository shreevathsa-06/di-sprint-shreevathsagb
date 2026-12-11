import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Users, UserPlus, Power, AlertTriangle, CheckCircle2 } from 'lucide-react';
import type { PublicUser, UserRole } from '../../shared/types';
import { createAdminUser, fetchAdminUsers, updateAdminUser } from '../lib/api';

interface UserManagementPanelProps {
  token: string;
}

export function UserManagementPanel({ token }: UserManagementPanelProps) {
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('KITCHEN_A');
  const [officeName, setOfficeName] = useState('');
  const [saving, setSaving] = useState(false);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await fetchAdminUsers(token);
      setUsers(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load user accounts.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  async function handleCreateUser(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (username.trim().length < 2 || password.length < 6) {
      setError('Username (min 2 chars) and password (min 6 chars) are required.');
      return;
    }
    if (role === 'OFFICE' && officeName.trim().length < 2) {
      setError('Office name is required for OFFICE accounts.');
      return;
    }

    setSaving(true);
    try {
      const created = await createAdminUser(
        {
          username: username.trim(),
          password,
          role,
          ...(role === 'OFFICE' ? { officeName: officeName.trim() } : {}),
        },
        token
      );
      setSuccess(`Created account "${created.username}" (${created.role}).`);
      setUsername('');
      setPassword('');
      setOfficeName('');
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create user.');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(user: PublicUser) {
    const action = user.isActive ? 'Deactivate' : 'Activate';
    if (!window.confirm(`${action} account "${user.username}"?`)) return;
    setError(null);
    setSuccess(null);
    try {
      await updateAdminUser(user.id, { isActive: !user.isActive }, token);
      setSuccess(`${action}d "${user.username}".`);
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update user.');
    }
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{success}</span>
        </div>
      )}

      <form
        onSubmit={handleCreateUser}
        className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <div className="flex items-center gap-2">
          <UserPlus className="h-5 w-5 text-amber-600" aria-hidden="true" />
          <h2 className="text-base font-bold text-slate-900">
            Create Staff or Office Account
          </h2>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="newUsername" className="block text-xs font-medium text-slate-700">
              Username
            </label>
            <input
              id="newUsername"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="e.g., kitchen_a_lead"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="newPassword" className="block text-xs font-medium text-slate-700">
              Password (min 6 chars)
            </label>
            <input
              id="newPassword"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="newRole" className="block text-xs font-medium text-slate-700">
              Role
            </label>
            <select
              id="newRole"
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="KITCHEN_A">KITCHEN_A</option>
              <option value="KITCHEN_B">KITCHEN_B</option>
              <option value="OFFICE">OFFICE</option>
              <option value="ADMIN">ADMIN</option>
            </select>
          </div>
          {role === 'OFFICE' && (
            <div>
              <label htmlFor="newOfficeName" className="block text-xs font-medium text-slate-700">
                Bound Office Name
              </label>
              <input
                id="newOfficeName"
                type="text"
                value={officeName}
                onChange={(e) => setOfficeName(e.target.value)}
                placeholder="e.g., Hebbal software office"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          )}
        </div>

        <button
          type="submit"
          disabled={saving}
          className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
        >
          <UserPlus className="h-4 w-4" aria-hidden="true" />
          {saving ? 'Creating...' : 'Create Account'}
        </button>
      </form>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50 px-6 py-3.5">
          <Users className="h-4 w-4 text-slate-600" aria-hidden="true" />
          <h3 className="text-sm font-bold text-slate-900">Authorized Accounts</h3>
        </div>
        {loading && users.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading accounts...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-white text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-3">Username</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Office</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="px-5 py-3 font-semibold text-slate-900">{u.username}</td>
                    <td className="px-4 py-3 text-xs font-semibold text-indigo-700">{u.role}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{u.officeName ?? '—'}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          u.isActive
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-rose-100 text-rose-800'
                        }`}
                      >
                        {u.isActive ? 'Active' : 'Deactivated'}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => void handleToggleActive(u)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Power className="h-3 w-3" aria-hidden="true" />
                        {u.isActive ? 'Deactivate' : 'Activate'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
