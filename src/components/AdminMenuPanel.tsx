import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Plus, Pencil, Power, CheckCircle2, AlertTriangle, Shield } from 'lucide-react';
import type { MenuCategory, MenuItem } from '../../shared/types';
import { createMenuItem, fetchAdminMenu, updateMenuItem } from '../lib/api';

interface AdminMenuPanelProps {
  token: string;
  onMenuUpdated: () => Promise<void>;
}

export function AdminMenuPanel({ token, onMenuUpdated }: AdminMenuPanelProps) {
  const [items, setItems] = useState<MenuItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<MenuCategory>('VEG');
  const [priceInr, setPriceInr] = useState('80');
  const [menuDate, setMenuDate] = useState('');
  const [saving, setSaving] = useState(false);

  const loadAdminMenu = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await fetchAdminMenu(token);
      setItems(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load menu items.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadAdminMenu();
  }, [loadAdminMenu]);

  function startEdit(item: MenuItem) {
    setEditingId(item.id);
    setName(item.name);
    setDescription(item.description);
    setCategory(item.category);
    setPriceInr(String(item.priceInr));
    setMenuDate(item.menuDate ?? '');
    setSuccess(null);
    setError(null);
  }

  function resetForm() {
    setEditingId(null);
    setName('');
    setDescription('');
    setCategory('VEG');
    setPriceInr('80');
    setMenuDate('');
  }

  async function handleSaveItem(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const numericPrice = Number(priceInr);
    if (!name.trim() || !Number.isFinite(numericPrice) || numericPrice <= 0) {
      setError('Enter a valid item name and positive price in INR.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        description: description.trim(),
        category,
        priceInr: numericPrice,
        menuDate: menuDate.trim() ? menuDate.trim() : null,
      };

      if (editingId) {
        await updateMenuItem(editingId, payload, token);
        setSuccess(
          `Updated "${payload.name}" (₹${payload.priceInr}). Historical orders keep their original price snapshot.`
        );
      } else {
        await createMenuItem(payload, token);
        setSuccess(`Added "${payload.name}" (₹${payload.priceInr}) to the menu.`);
      }

      resetForm();
      await loadAdminMenu();
      await onMenuUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save menu item.');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleAvailability(item: MenuItem) {
    setError(null);
    setSuccess(null);
    try {
      await updateMenuItem(item.id, { isAvailable: !item.isAvailable }, token);
      setSuccess(
        `"${item.name}" is now ${!item.isAvailable ? 'available' : 'deactivated'} for office ordering.`
      );
      await loadAdminMenu();
      await onMenuUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update availability.');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600 shadow-sm">
        <Shield className="h-4 w-4 text-emerald-600" aria-hidden="true" />
        <span>
          <strong>Admin Menu Management</strong> — Changes immediately update the Office Ordering
          menu while preserving historical order price snapshots.
        </span>
      </div>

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
        onSubmit={handleSaveItem}
        className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <h2 className="text-base font-bold text-slate-900">
          {editingId ? 'Edit Menu Item' : 'Add New Menu Item'}
        </h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label htmlFor="menuItemName" className="block text-xs font-medium text-slate-700">
              Item Name <span className="text-rose-600">*</span>
            </label>
            <input
              id="menuItemName"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Executive Veg Tiffin"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-amber-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="menuItemCategory" className="block text-xs font-medium text-slate-700">
              Category
            </label>
            <select
              id="menuItemCategory"
              value={category}
              onChange={(e) => setCategory(e.target.value as MenuCategory)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-amber-500 focus:outline-none"
            >
              <option value="VEG">Vegetarian</option>
              <option value="NON_VEG">Non-Vegetarian</option>
            </select>
          </div>

          <div>
            <label htmlFor="menuItemPrice" className="block text-xs font-medium text-slate-700">
              Price per Box (₹) <span className="text-rose-600">*</span>
            </label>
            <input
              id="menuItemPrice"
              type="number"
              min={1}
              step="0.01"
              value={priceInr}
              onChange={(e) => setPriceInr(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-amber-500 focus:outline-none"
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="menuItemDesc" className="block text-xs font-medium text-slate-700">
              Description
            </label>
            <input
              id="menuItemDesc"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Contents or meal details"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-amber-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="menuItemDate" className="block text-xs font-medium text-slate-700">
              Specific Date (Optional)
            </label>
            <input
              id="menuItemDate"
              type="date"
              value={menuDate}
              onChange={(e) => setMenuDate(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-amber-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-amber-700 disabled:opacity-60"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Add Menu Item'}
          </button>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel Edit
            </button>
          )}
        </div>
      </form>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 bg-slate-50 px-6 py-3.5">
          <h3 className="text-sm font-bold text-slate-900">Configured Menu Items</h3>
        </div>

        {loading && items.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading menu items...</div>
        ) : items.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No menu items configured yet. Add your first item above.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-white text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-3">Item</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3 text-right">Price</th>
                  <th className="px-4 py-3">Schedule</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5">
                      <div className="font-semibold text-slate-900">{item.name}</div>
                      {item.description && (
                        <div className="text-xs text-slate-500">{item.description}</div>
                      )}
                      {item.source === 'DEMO' && (
                        <span className="mt-1 inline-block rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                          Demo Item
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          item.category === 'VEG'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-rose-100 text-rose-800'
                        }`}
                      >
                        {item.category === 'VEG' ? 'Veg' : 'Non-Veg'}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-right font-bold text-slate-900">
                      ₹{item.priceInr.toLocaleString('en-IN')}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600">
                      {item.menuDate ?? 'All Dates'}
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          item.isAvailable
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-200 text-slate-700'
                        }`}
                      >
                        {item.isAvailable ? 'Available' : 'Inactive'}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => startEdit(item)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Pencil className="h-3 w-3" aria-hidden="true" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleAvailability(item)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Power className="h-3 w-3" aria-hidden="true" />
                          {item.isAvailable ? 'Deactivate' : 'Activate'}
                        </button>
                      </div>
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
