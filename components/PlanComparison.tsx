import { Check, ChevronDown, Minus } from "lucide-react";
import { PLAN_KEYS, PLANS } from "@/lib/plans/catalog";
import { COMPARISON } from "@/lib/plans/pricing-content";

function Cell({ value }: { value: boolean | string }) {
    if (typeof value === "string") return <span className="tabular-nums">{value}</span>;
    const Icon = value ? Check : Minus;
    return (
        <>
            <Icon aria-hidden="true" className={value ? "size-4" : "size-4 text-z-muted"} />
            <span className="sr-only">{value ? "Included" : "Not included"}</span>
        </>
    );
}

export function PlanComparison() {
    return (
        <details className="group mt-6 rounded-2xl border border-z-line bg-z-surface">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-2xl px-6 py-5 text-lg font-medium sm:px-9 [&::-webkit-details-marker]:hidden">
                Compare every feature
                <ChevronDown
                    aria-hidden="true"
                    className="size-5 transition-transform duration-300 ease-out-expo group-open:rotate-180"
                />
            </summary>
            <div className="overflow-x-auto px-6 pb-6 sm:px-9">
                <table className="w-full min-w-120 text-left text-[15px]">
                    <thead>
                        <tr className="border-b border-z-line">
                            <th scope="col" className="py-3 pr-4 font-medium">
                                <span className="sr-only">Feature</span>
                            </th>
                            {PLAN_KEYS.map((plan) => (
                                <th key={plan} scope="col" className="w-1/5 py-3 pr-4 font-medium">
                                    {PLANS[plan].label}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {COMPARISON.map(({ label, values }) => (
                            <tr key={label} className="border-b border-z-line last:border-0">
                                <th scope="row" className="py-3 pr-4 font-normal text-z-muted">
                                    {label}
                                </th>
                                {PLAN_KEYS.map((plan) => (
                                    <td key={plan} className="py-3 pr-4">
                                        <Cell value={values[plan]} />
                                    </td>
                                ))}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </details>
    );
}
