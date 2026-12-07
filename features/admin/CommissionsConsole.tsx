"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api-client";
import { inr } from "@/lib/format";
import { Modal } from "@/components/ui/primitives";
import { Flash, TextField, useFlash } from "@/features/admin/AdminChrome";
import type { CommissionSlab, ServiceCommission } from "@/features/admin/types";

const OPEN_ENDED = 999999999;

type SlabDraft = {
  key: string;
  slabMin: string;
  slabMax: string;
  source: "BANK" | "CUSTOMER";
  mode: "FIXED" | "PERCENT";
  value: string;
  customerChargeMin: string;
  retailerSplit: string;
  distributorSplit: string;
  hubSplit: string;
  platformSplit: string;
};

type Draft = {
  serviceCode: string;
  name: string;
  customerCapable: boolean;
  slabs: SlabDraft[];
  vendorCommission?: string;
};

function money(raw: string) {
  const n = Number(raw || 0);
  return Number.isFinite(n) ? n : 0;
}

function toDraft(slab: CommissionSlab, index: number): SlabDraft {
  return {
    key: slab.id ?? `slab-${index}`,
    slabMin: String(slab.slabMin ?? 0),
    slabMax: String(slab.slabMax ?? OPEN_ENDED),
    source: slab.source === "CUSTOMER" ? "CUSTOMER" : "BANK",
    mode: slab.mode === "PERCENT" ? "PERCENT" : "FIXED",
    value: String(slab.value ?? 0),
    customerChargeMin: String(slab.customerChargeMin ?? 0),
    retailerSplit: String(slab.retailerSplit ?? 0),
    distributorSplit: String(slab.distributorSplit ?? 0),
    hubSplit: String(slab.hubSplit ?? 0),
    platformSplit: String(slab.platformSplit ?? 0),
  };
}

function emptySlab(slabMin: string): SlabDraft {
  return {
    key: `new-${Math.random().toString(36).slice(2, 9)}`,
    slabMin,
    slabMax: "",
    source: "BANK",
    mode: "FIXED",
    value: "0",
    customerChargeMin: "0",
    retailerSplit: "0",
    distributorSplit: "0",
    hubSplit: "0",
    platformSplit: "0",
  };
}

function bandLabel(min: number, max: number) {
  return max >= OPEN_ENDED ? `${inr(min)} and above` : `${inr(min)} – ${inr(max)}`;
}

function slabTotal(slab: SlabDraft) {
  return (
    money(slab.retailerSplit) + money(slab.distributorSplit) + money(slab.hubSplit) + money(slab.platformSplit)
  );
}

/** One message per problem, in the order an admin would fix them. */
function slabProblems(slabs: SlabDraft[]): string[] {
  const problems: string[] = [];
  slabs.forEach((slab, index) => {
    const min = money(slab.slabMin);
    const max = money(slab.slabMax);
    if (slab.slabMax.trim() === "") {
      problems.push(`Slab ${index + 1} needs a maximum amount.`);
    } else if (max < min) {
      problems.push(`Slab ${index + 1} ends below where it starts.`);
    }
    const total = slabTotal(slab);
    if (money(slab.value) > 0 && Math.abs(total - 100) > 0.001) {
      problems.push(`Slab ${index + 1} splits total ${total.toFixed(2)}%, not 100%.`);
    }
    if (money(slab.value) === 0 && total > 0) {
      problems.push(`Slab ${index + 1} has a split but no commission amount.`);
    }
  });
  const ordered = [...slabs].sort((a, b) => money(a.slabMin) - money(b.slabMin));
  for (let i = 1; i < ordered.length; i += 1) {
    const previous = ordered[i - 1];
    const current = ordered[i];
    const previousMax = money(previous.slabMax);
    const currentMin = money(current.slabMin);
    if (currentMin <= previousMax) {
      problems.push(
        `${bandLabel(money(current.slabMin), money(current.slabMax))} overlaps ${bandLabel(money(previous.slabMin), previousMax)}. Start it above ${inr(previousMax)}.`,
      );
    }
  }
  return problems;
}

function slabGaps(slabs: SlabDraft[]): string[] {
  const ordered = [...slabs].sort((a, b) => money(a.slabMin) - money(b.slabMin));
  const gaps: string[] = [];
  for (let i = 1; i < ordered.length; i += 1) {
    const previousMax = money(ordered[i - 1].slabMax);
    const currentMin = money(ordered[i].slabMin);
    if (currentMin > previousMax + 1) {
      gaps.push(`Amounts between ${inr(previousMax)} and ${inr(currentMin)} earn no commission.`);
    }
  }
  return gaps;
}

export function CommissionsConsole({ token }: { token: string | null }) {
  const flash = useFlash();
  const [rows, setRows] = useState<ServiceCommission[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const data = await api<ServiceCommission[]>("/api/v1/admin/commissions", { token });
      setRows(Array.isArray(data) ? data : []);
    } catch (e) {
      flash.fail(e, "Could not load commissions");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (token) load();
  }, [token]);

  function open(row: ServiceCommission) {
    const slabs = Array.isArray(row.slabs) ? row.slabs : [];
    setDraft({
      serviceCode: row.serviceCode,
      name: row.name || row.serviceCode,
      customerCapable: row.customerCapable,
      slabs: slabs.length > 0 ? slabs.map(toDraft) : [emptySlab("0")],
      vendorCommission: row.serviceCode === "HOSPI_CASH" ? String(row.vendorCommission ?? 0) : undefined,
    });
  }

  function patch(key: string, change: Partial<SlabDraft>) {
    setDraft((current) =>
      current
        ? { ...current, slabs: current.slabs.map((slab) => (slab.key === key ? { ...slab, ...change } : slab)) }
        : current,
    );
  }

  function addSlab() {
    setDraft((current) => {
      if (!current) return current;
      const highest = current.slabs.reduce((top, slab) => Math.max(top, money(slab.slabMax)), 0);
      const nextMin = highest > 0 && highest < OPEN_ENDED ? String(highest + 1) : "";
      return { ...current, slabs: [...current.slabs, emptySlab(nextMin)] };
    });
  }

  function removeSlab(key: string) {
    setDraft((current) =>
      current ? { ...current, slabs: current.slabs.filter((slab) => slab.key !== key) } : current,
    );
  }

  const problems = useMemo(() => (draft ? slabProblems(draft.slabs) : []), [draft]);
  const gaps = useMemo(() => (draft ? slabGaps(draft.slabs) : []), [draft]);

  function example(slab: SlabDraft) {
    const min = money(slab.slabMin);
    const max = money(slab.slabMax);
    const amount = max >= OPEN_ENDED || max <= 0 ? Math.max(min, 1000) : Math.round((min + max) / 2);
    const value = money(slab.value);
    const floor = slab.source === "CUSTOMER" && slab.mode === "PERCENT" ? money(slab.customerChargeMin) : 0;
    const commission = slab.mode === "PERCENT" ? Math.max((amount * value) / 100, floor) : value;
    const share = (pct: string) => (commission * money(pct)) / 100;
    const customerPays = slab.source === "CUSTOMER" ? amount + commission : amount;
    return `On ${inr(amount)} the commission is ${inr(commission)}: retailer ${inr(share(slab.retailerSplit))}, distributor ${inr(share(slab.distributorSplit))}, hub ${inr(share(slab.hubSplit))}, platform ${inr(share(slab.platformSplit))}. The customer pays ${inr(customerPays)}.`;
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    if (problems.length > 0) {
      flash.fail(new Error(problems[0]), "Could not save commission");
      return;
    }
    setBusy(true);
    try {
      await api(`/api/v1/admin/services/${draft.serviceCode}/commission`, {
        token,
        method: "PUT",
        body: JSON.stringify({
          slabs: draft.slabs.map((slab) => ({
            slabMin: money(slab.slabMin),
            slabMax: money(slab.slabMax),
            source: slab.source,
            mode: slab.mode,
            value: money(slab.value),
            customerChargeMin:
              slab.source === "CUSTOMER" && slab.mode === "PERCENT" ? money(slab.customerChargeMin) : 0,
            retailerSplit: money(slab.retailerSplit),
            distributorSplit: money(slab.distributorSplit),
            hubSplit: money(slab.hubSplit),
            platformSplit: money(slab.platformSplit),
          })),
          ...(draft.vendorCommission != null ? { vendorCommission: money(draft.vendorCommission) } : {}),
        }),
      });
      flash.ok(`Commission saved for ${draft.name}.`);
      setDraft(null);
      await load();
    } catch (err) {
      flash.fail(err, "Could not save commission");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-[2.5rem] border border-slate-200/80 bg-white p-6 shadow-sm space-y-5">
      <div>
        <h3 className="font-display text-xl font-bold text-navy-950">Service commissions</h3>
        <p className="mt-0.5 text-xs text-slate-500">
          Each service can be priced in amount slabs, for example {inr(1)} – {inr(1000)} and then {inr(1001)} – {inr(2000)}. Slabs include both ends and cannot overlap. Bank means the provider pays the commission. Customer means it is collected on top of the transaction.
        </p>
      </div>
      <Flash message={flash.message} error={flash.error} />
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl bg-slate-100" />
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          {rows.map((row) => {
            const slabs = Array.isArray(row.slabs) ? row.slabs : [];
            return (
              <div key={row.serviceCode} className="rounded-2xl border border-slate-200/80 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold text-navy-950">{row.name || row.serviceCode}</p>
                    <p className="font-mono text-[11px] text-slate-500">
                      {row.serviceCode} · {slabs.length === 1 ? "1 slab" : `${slabs.length} slabs`}
                    </p>
                  </div>
                  <button type="button" className="text-xs font-bold text-emerald-700 underline" onClick={() => open(row)}>
                    {slabs.length === 0 ? "Set commission" : "Edit slabs"}
                  </button>
                </div>
                {slabs.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-500">No commission set, so nothing is earned on this service.</p>
                ) : (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        <tr>
                          <th className="py-1 pr-4">Slab</th>
                          <th className="py-1 pr-4">Source</th>
                          <th className="py-1 pr-4">Commission</th>
                          <th className="py-1 pr-4">Retailer</th>
                          <th className="py-1 pr-4">Distributor</th>
                          <th className="py-1 pr-4">Hub</th>
                          <th className="py-1">Platform</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {slabs.map((slab, index) => (
                          <tr key={slab.id ?? index}>
                            <td className="py-2 pr-4 text-xs font-semibold text-navy-950">
                              {bandLabel(slab.slabMin, slab.slabMax)}
                            </td>
                            <td className="py-2 pr-4">
                              <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${slab.source === "CUSTOMER" ? "bg-amber-50 text-amber-800" : "bg-emerald-50 text-emerald-800"}`}>
                                {slab.source}
                              </span>
                            </td>
                            <td className="py-2 pr-4 text-xs font-semibold text-navy-950">
                              {slab.mode === "PERCENT" ? `${slab.value}%` : inr(slab.value)}
                              {slab.source === "CUSTOMER" && slab.mode === "PERCENT" && slab.customerChargeMin > 0
                                ? ` · min ${inr(slab.customerChargeMin)}`
                                : ""}
                            </td>
                            <td className="py-2 pr-4 text-xs">{slab.retailerSplit}%</td>
                            <td className="py-2 pr-4 text-xs">{slab.distributorSplit}%</td>
                            <td className="py-2 pr-4 text-xs">{slab.hubSplit}%</td>
                            <td className="py-2 text-xs">{slab.platformSplit}%</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={draft != null}
        wide
        title="Commission slabs"
        description="Each slab covers an amount band, both ends included. Start a slab ₹1 above the previous maximum."
      >
        {draft && (
          <form onSubmit={save} className="space-y-4">
            <p className="text-sm font-bold text-navy-950">{draft.name}</p>
            {!draft.customerCapable && (
              <p className="text-xs text-slate-500">
                This service pays the retailer from the bank, so nothing extra is collected from the customer.
              </p>
            )}
            {draft.slabs.map((slab, index) => {
              const total = slabTotal(slab);
              const totalOk = Math.abs(total - 100) < 0.001 || (money(slab.value) === 0 && total === 0);
              return (
                <div key={slab.key} className="space-y-3 rounded-2xl border border-slate-200/80 p-4">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Slab {index + 1}</p>
                    {draft.slabs.length > 1 && (
                      <button
                        type="button"
                        className="text-xs font-bold text-rose-700 underline"
                        onClick={() => removeSlab(slab.key)}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <TextField
                      label="From amount (₹)"
                      inputMode="numeric"
                      value={slab.slabMin}
                      onChange={(slabMin) => patch(slab.key, { slabMin })}
                    />
                    <TextField
                      label="To amount (₹)"
                      inputMode="numeric"
                      placeholder={`${OPEN_ENDED} for no upper limit`}
                      value={slab.slabMax}
                      onChange={(slabMax) => patch(slab.key, { slabMax })}
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {(["BANK", "CUSTOMER"] as const).map((source) => {
                      const blocked = source === "CUSTOMER" && !draft.customerCapable;
                      return (
                        <button
                          key={source}
                          type="button"
                          disabled={blocked}
                          onClick={() => patch(slab.key, { source })}
                          className={`rounded-xl px-3 py-1.5 text-xs font-bold ${slab.source === source ? "bg-navy-950 text-white" : "border border-slate-200 text-slate-600"} ${blocked ? "cursor-not-allowed opacity-40" : ""}`}
                        >
                          {source === "BANK" ? "From bank" : "From customer"}
                        </button>
                      );
                    })}
                    {(["FIXED", "PERCENT"] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => patch(slab.key, { mode })}
                        className={`rounded-xl px-3 py-1.5 text-xs font-bold ${slab.mode === mode ? "bg-navy-950 text-white" : "border border-slate-200 text-slate-600"}`}
                      >
                        {mode === "FIXED" ? "Fixed amount" : "Percentage"}
                      </button>
                    ))}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <TextField
                      label={slab.mode === "FIXED" ? "Commission (₹)" : "Commission (%)"}
                      inputMode="numeric"
                      value={slab.value}
                      onChange={(value) => patch(slab.key, { value })}
                    />
                    {slab.source === "CUSTOMER" && slab.mode === "PERCENT" && (
                      <TextField
                        label="Minimum charge (₹)"
                        inputMode="numeric"
                        value={slab.customerChargeMin}
                        onChange={(customerChargeMin) => patch(slab.key, { customerChargeMin })}
                      />
                    )}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <TextField label="Retailer split (%)" inputMode="numeric" value={slab.retailerSplit} onChange={(retailerSplit) => patch(slab.key, { retailerSplit })} />
                    <TextField label="Distributor split (%)" inputMode="numeric" value={slab.distributorSplit} onChange={(distributorSplit) => patch(slab.key, { distributorSplit })} />
                    <TextField label="Hub split (%)" inputMode="numeric" value={slab.hubSplit} onChange={(hubSplit) => patch(slab.key, { hubSplit })} />
                    <TextField label="Platform split (%)" inputMode="numeric" value={slab.platformSplit} onChange={(platformSplit) => patch(slab.key, { platformSplit })} />
                  </div>
                  <p className={`text-xs font-bold ${totalOk ? "text-emerald-700" : "text-rose-700"}`}>
                    Splits total {total.toFixed(2)}%. They must total 100%.
                  </p>
                  <p className="text-xs text-slate-600">{example(slab)}</p>
                </div>
              );
            })}
            <button type="button" className="btn-secondary text-xs" onClick={addSlab}>
              Add slab
            </button>
            {problems.length > 0 && (
              <ul className="space-y-1 rounded-2xl bg-rose-50 p-3 text-xs font-semibold text-rose-800">
                {problems.map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            )}
            {problems.length === 0 && gaps.length > 0 && (
              <ul className="space-y-1 rounded-2xl bg-amber-50 p-3 text-xs font-semibold text-amber-800">
                {gaps.map((gap) => (
                  <li key={gap}>{gap}</li>
                ))}
              </ul>
            )}
            {draft.vendorCommission != null && (
              <>
                <TextField
                  label="Vendor commission (₹)"
                  inputMode="numeric"
                  value={draft.vendorCommission}
                  onChange={(vendorCommission) => setDraft({ ...draft, vendorCommission })}
                />
                <p className="text-xs text-slate-600">Vendor commission is a flat amount. It is written when activation is Success and settled offline.</p>
              </>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary text-xs" disabled={busy} onClick={() => setDraft(null)}>Cancel</button>
              <button type="submit" className="btn-primary text-xs" disabled={busy || problems.length > 0}>
                {busy ? "Saving..." : "Save commission"}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
