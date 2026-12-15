import React, { useMemo, useState } from 'react';
import { addDoc, collection, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { AlertTriangle, Minus, Pill, Plus, Search, X } from 'lucide-react';
import { db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import { recordAuditLog } from '../lib/audit';
import { clampString, formatDateFr, formatFcfa } from '../lib/formatters';
import { useAuth } from '../contexts/AuthContext';
import {
  PHARMACY_CATEGORY_LABELS,
  PharmacyCategory,
  PharmacyItem,
} from '../types/clinic';

interface PharmacyModuleProps {
  items: PharmacyItem[];
  loading: boolean;
}

export function PharmacyModule({ items, loading }: PharmacyModuleProps) {
  const { firebaseUser, userAccount, clinicId, effectiveRole } = useAuth();
  const canManage =
    effectiveRole === 'admin' ||
    effectiveRole === 'medecin' ||
    effectiveRole === 'infirmier' ||
    effectiveRole === 'pharmacien';

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'tous' | PharmacyCategory>('tous');
  const [onlyAlerts, setOnlyAlerts] = useState(false);
  const [showModal, setShowModal] = useState(false);

  const [name, setName] = useState('');
  const [category, setCategory] = useState<PharmacyCategory>('comprime');
  const [dosageForm, setDosageForm] = useState('');
  const [unit, setUnit] = useState('Boîte');
  const [stockQuantity, setStockQuantity] = useState(20);
  const [minThreshold, setMinThreshold] = useState(10);
  const [unitPriceFcfa, setUnitPriceFcfa] = useState(1000);
  const [batchNumber, setBatchNumber] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (categoryFilter !== 'tous' && item.category !== categoryFilter) return false;
      if (onlyAlerts && item.stockQuantity > item.minThreshold) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.sku.toLowerCase().includes(q) ||
        item.batchNumber.toLowerCase().includes(q)
      );
    });
  }, [items, categoryFilter, onlyAlerts, search]);

  const summary = useMemo(() => {
    const lowCount = items.filter((i) => i.stockQuantity <= i.minThreshold && i.stockQuantity > 0).length;
    const outCount = items.filter((i) => i.stockQuantity === 0).length;
    const inventoryValue = items.reduce(
      (sum, i) => sum + i.stockQuantity * i.unitPriceFcfa,
      0,
    );
    return { lowCount, outCount, inventoryValue };
  }, [items]);

  const handleCreateItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !clinicId || !canManage) return;
    const cleanName = clampString(name, 140);
    if (cleanName.length < 2) {
      setFormError('Indiquez la dénomination du produit.');
      return;
    }

    setSubmitting(true);
    setFormError(null);
    const sku = `MED-${new Date().getFullYear()}-${String(items.length + 1).padStart(3, '0')}`;
    const actorName = clampString(
      userAccount?.displayName || firebaseUser.displayName || 'Personnel',
      100,
    );

    try {
      const ref = await addDoc(collection(db, 'clinics', clinicId, 'pharmacyItems'), {
        sku,
        name: cleanName,
        category,
        dosageForm: clampString(dosageForm, 80),
        unit: clampString(unit || 'Unité', 30),
        stockQuantity: Math.max(0, Math.min(1_000_000, Math.round(Number(stockQuantity) || 0))),
        minThreshold: Math.max(0, Math.min(100_000, Math.round(Number(minThreshold) || 0))),
        unitPriceFcfa: Math.max(0, Math.min(5_000_000, Math.round(Number(unitPriceFcfa) || 0))),
        batchNumber: clampString(batchNumber, 40),
        expiryDate: /^\d{4}-\d{2}-\d{2}$/.test(expiryDate) ? expiryDate : '',
        updatedByUid: firebaseUser.uid,
        updatedByName: actorName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await recordAuditLog({
        clinicId,
        action: 'creation',
        entityType: 'pharmacie',
        entityId: ref.id,
        entityLabel: `${sku} · ${cleanName}`,
        details: `Entrée produit pharmacie : ${stockQuantity} ${unit} à ${formatFcfa(unitPriceFcfa)}.`,
        actorUid: firebaseUser.uid,
        actorName,
        actorRole: effectiveRole,
      });

      setName('');
      setDosageForm('');
      setBatchNumber('');
      setExpiryDate('');
      setShowModal(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `clinics/${clinicId}/pharmacyItems`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdjustStock = async (item: PharmacyItem, delta: number) => {
    if (!firebaseUser || !clinicId || !canManage) return;
    const nextQty = Math.max(0, Math.min(1_000_000, item.stockQuantity + delta));
    if (nextQty === item.stockQuantity) return;

    setUpdatingId(item.id);
    const actorName = clampString(
      userAccount?.displayName || firebaseUser.displayName || 'Personnel',
      100,
    );

    try {
      await updateDoc(doc(db, 'clinics', clinicId, 'pharmacyItems', item.id), {
        stockQuantity: nextQty,
        updatedByUid: firebaseUser.uid,
        updatedByName: actorName,
        updatedAt: serverTimestamp(),
      });

      await recordAuditLog({
        clinicId,
        action: 'modification',
        entityType: 'pharmacie',
        entityId: item.id,
        entityLabel: `${item.sku} · ${item.name}`,
        details: `Mouvement stock (${delta > 0 ? `+${delta}` : delta}) : ${item.stockQuantity} -> ${nextQty} ${item.unit}.`,
        actorUid: firebaseUser.uid,
        actorName,
        actorRole: effectiveRole,
      });
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `clinics/${clinicId}/pharmacyItems/${item.id}`,
      );
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0B2239]">
            Pharmacie &amp; Stock
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Suivi des médicaments, consommables, lots, dates de péremption et seuils d’alerte.
          </p>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={() => {
              setFormError(null);
              setShowModal(true);
            }}
            className="min-h-[44px] px-4 py-2.5 bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium rounded-lg inline-flex items-center gap-2 transition-colors cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Ajouter un produit</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-[#DDE7EA] rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Valorisation du stock</p>
          <p className="mt-1 text-xl font-bold font-mono tabular-nums text-[#0B2239]">
            {formatFcfa(summary.inventoryValue)}
          </p>
        </div>
        <div className="bg-white border border-[#DDE7EA] rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Stock sous le seuil</p>
          <p
            className={`mt-1 text-2xl font-bold font-mono tabular-nums ${
              summary.lowCount > 0 ? 'text-amber-700' : 'text-[#0B2239]'
            }`}
          >
            {summary.lowCount}
          </p>
        </div>
        <div className="bg-white border border-[#DDE7EA] rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Ruptures de stock</p>
          <p
            className={`mt-1 text-2xl font-bold font-mono tabular-nums ${
              summary.outCount > 0 ? 'text-red-700' : 'text-[#0B2239]'
            }`}
          >
            {summary.outCount}
          </p>
        </div>
      </div>

      <div className="bg-white border border-[#DDE7EA] rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher produit, code MED ou numéro de lot…"
            className="w-full min-h-[40px] pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filtrer par catégorie"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'tous' | PharmacyCategory)}
            className="min-h-[40px] px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="tous">Toutes catégories</option>
            {(Object.keys(PHARMACY_CATEGORY_LABELS) as PharmacyCategory[]).map((c) => (
              <option key={c} value={c}>
                {PHARMACY_CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setOnlyAlerts((v) => !v)}
            className={`min-h-[40px] px-3 py-1.5 text-xs font-medium rounded-lg border inline-flex items-center gap-1.5 cursor-pointer ${
              onlyAlerts
                ? 'bg-amber-50 border-amber-300 text-amber-900'
                : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>Alertes stock uniquement</span>
          </button>
        </div>
      </div>

      <div className="bg-white border border-[#DDE7EA] rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-14 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <Pill className="w-8 h-8 text-slate-400 mx-auto" />
            <p className="text-sm font-medium text-slate-700">
              Aucun produit pharmaceutique trouvé.
            </p>
          </div>
        ) : (
          <>
            {/* Cartes mobiles */}
            <div className="md:hidden divide-y divide-slate-100">
              {filtered.map((item) => {
                const isOut = item.stockQuantity === 0;
                const isLow = item.stockQuantity <= item.minThreshold && !isOut;
                return (
                  <div key={item.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-sm text-[#0B2239]">{item.name}</p>
                        <p className="text-xs text-slate-500">
                          <span className="font-mono">{item.sku}</span>
                          {item.dosageForm ? ` · ${item.dosageForm}` : ''}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p
                          className={`text-sm font-mono tabular-nums font-bold ${
                            isOut
                              ? 'text-red-700'
                              : isLow
                                ? 'text-amber-700'
                                : 'text-emerald-800'
                          }`}
                        >
                          {item.stockQuantity} {item.unit}
                        </p>
                        <p className="text-[11px] text-slate-400 font-mono">
                          Min. {item.minThreshold}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                      <span>{PHARMACY_CATEGORY_LABELS[item.category]}</span>
                      <span className="font-mono tabular-nums font-semibold text-[#0B2239]">
                        {formatFcfa(item.unitPriceFcfa)}
                      </span>
                    </div>

                    {(item.batchNumber || item.expiryDate) && (
                      <p className="text-xs text-slate-500">
                        Lot : <span className="font-mono">{item.batchNumber || '—'}</span>
                        {item.expiryDate ? ` · Exp. ${formatDateFr(item.expiryDate)}` : ''}
                      </p>
                    )}

                    {canManage && (
                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          aria-label={`Sortir 1 ${item.unit} de ${item.name}`}
                          disabled={updatingId === item.id || item.stockQuantity === 0}
                          onClick={() => void handleAdjustStock(item, -1)}
                          className="min-h-[44px] px-4 flex items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 text-xs font-medium cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                          <span>1</span>
                        </button>
                        <button
                          type="button"
                          aria-label={`Ajouter 5 ${item.unit} de ${item.name}`}
                          disabled={updatingId === item.id}
                          onClick={() => void handleAdjustStock(item, 5)}
                          className="min-h-[44px] px-4 flex items-center justify-center rounded-lg border border-teal-300 bg-teal-50 text-teal-800 hover:bg-teal-100 text-xs font-semibold cursor-pointer"
                        >
                          +5 {item.unit}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Tableau Desktop */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
              <thead className="bg-[#F9FCFC] border-b border-[#DDE7EA] text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-semibold">Produit &amp; Forme</th>
                  <th className="py-3 px-4 font-semibold">Catégorie</th>
                  <th className="py-3 px-4 font-semibold">Lot &amp; Péremption</th>
                  <th className="py-3 px-4 font-semibold text-right">Prix unitaire</th>
                  <th className="py-3 px-4 font-semibold text-right">Stock</th>
                  {canManage && <th className="py-3 px-4 font-semibold text-right">Mouvement</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((item) => {
                  const isOut = item.stockQuantity === 0;
                  const isLow = item.stockQuantity <= item.minThreshold && !isOut;
                  return (
                    <tr key={item.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <p className="font-semibold text-[#0B2239]">{item.name}</p>
                        <p className="text-[11px] text-slate-500">
                          <span className="font-mono">{item.sku}</span>
                          {item.dosageForm ? ` · ${item.dosageForm}` : ''}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-slate-700">
                        {PHARMACY_CATEGORY_LABELS[item.category]}
                      </td>
                      <td className="py-3 px-4 text-slate-600">
                        <span className="font-mono">{item.batchNumber || '—'}</span>
                        {item.expiryDate && (
                          <span className="block text-[11px] text-slate-500">
                            Exp. : {formatDateFr(item.expiryDate)}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                        {formatFcfa(item.unitPriceFcfa)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        <span
                          className={`font-bold ${
                            isOut
                              ? 'text-red-700'
                              : isLow
                                ? 'text-amber-700'
                                : 'text-emerald-800'
                          }`}
                        >
                          {item.stockQuantity} {item.unit}
                        </span>
                        <span className="block text-[11px] text-slate-400">
                          Min. {item.minThreshold}
                        </span>
                      </td>
                      {canManage && (
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              aria-label={`Sortir 1 ${item.unit} de ${item.name}`}
                              disabled={updatingId === item.id || item.stockQuantity === 0}
                              onClick={() => void handleAdjustStock(item, -1)}
                              className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Ajouter 5 ${item.unit} de ${item.name}`}
                              disabled={updatingId === item.id}
                              onClick={() => void handleAdjustStock(item, 5)}
                              className="min-h-[34px] px-2.5 flex items-center justify-center rounded-lg border border-teal-300 bg-teal-50 text-teal-800 hover:bg-teal-100 text-[11px] font-semibold cursor-pointer"
                            >
                              +5
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>
        )}
      </div>

      {showModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Ajouter un produit à la pharmacie"
        >
          <div className="bg-white border border-[#DDE7EA] rounded-t-2xl sm:rounded-xl max-w-lg w-full overflow-hidden shadow-xl max-h-[92vh] overflow-y-auto">
            <div className="px-6 py-4 border-b border-[#DDE7EA] flex items-center justify-between gap-4">
              <h2 className="text-base font-bold text-[#0B2239]">Nouveau produit pharmacie</h2>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                aria-label="Fermer"
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleCreateItem(e)} className="p-6 space-y-4">
              {formError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {formError}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Dénomination (DCI / Produit) *
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={140}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex. : Amoxicilline 1 g"
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Catégorie</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as PharmacyCategory)}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {(Object.keys(PHARMACY_CATEGORY_LABELS) as PharmacyCategory[]).map((c) => (
                      <option key={c} value={c}>
                        {PHARMACY_CATEGORY_LABELS[c]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Conditionnement / Forme
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={dosageForm}
                    onChange={(e) => setDosageForm(e.target.value)}
                    placeholder="Ex. : Boîte de 12 comprimés"
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Unité *</label>
                  <input
                    type="text"
                    required
                    maxLength={30}
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    placeholder="Boîte / Flacon"
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Stock initial *
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    max={1000000}
                    value={stockQuantity}
                    onChange={(e) => setStockQuantity(Number(e.target.value))}
                    className="w-full min-h-[42px] px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Seuil d’alerte
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100000}
                    value={minThreshold}
                    onChange={(e) => setMinThreshold(Number(e.target.value))}
                    className="w-full min-h-[42px] px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Prix unitaire (FCFA)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={5000000}
                    value={unitPriceFcfa}
                    onChange={(e) => setUnitPriceFcfa(Number(e.target.value))}
                    className="w-full min-h-[42px] px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">N° de lot</label>
                  <input
                    type="text"
                    maxLength={40}
                    value={batchNumber}
                    onChange={(e) => setBatchNumber(e.target.value)}
                    placeholder="LOT-2026-01"
                    className="w-full min-h-[42px] px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Péremption
                  </label>
                  <input
                    type="date"
                    value={expiryDate}
                    onChange={(e) => setExpiryDate(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="min-h-[42px] px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[42px] px-5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
                >
                  {submitting ? 'Enregistrement…' : 'Ajouter au stock'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
