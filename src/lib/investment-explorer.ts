export interface InvestmentExplorerInput {
  mode: "sip" | "lump_sum";
  initialAmount: number;
  monthlyContribution: number;
  annualStepUpPct: number; // e.g. 10 = increase SIP by 10% each year
  years: number;
  expectedAnnualReturnPct: number;
  inflationPct: number;
}

export interface InvestmentYearRow {
  year: number;
  invested: number;
  bearValue: number;
  baseValue: number;
  bullValue: number;
  realBaseValue: number;
}

export interface InvestmentExplorerResult {
  totalInvested: number;
  baseFinalValue: number;
  realBaseFinalValue: number;
  bearFinalValue: number;
  bullFinalValue: number;
  wealthGainBase: number;
  xirrApproxPct: number;
  yearlySchedule: InvestmentYearRow[];
  disclaimer: string;
}

function r0(n: number): number {
  return Math.round(n);
}

/**
 * Hypothetical SIP / Step-Up SIP / Lump-Sum scenario explorer with inflation
 * adjustment and Bear (−3%) / Base / Bull (+3%) compounding bands.
 */
export function computeInvestmentExplorer(
  input: InvestmentExplorerInput
): InvestmentExplorerResult {
  const years = Math.max(1, Math.min(40, Math.round(input.years)));
  const baseRate = Math.max(-10, Math.min(35, input.expectedAnnualReturnPct)) / 100;
  const bearRate = Math.max(-15, baseRate - 0.03);
  const bullRate = Math.min(40, baseRate + 0.03);
  const inflation = Math.max(0, Math.min(20, input.inflationPct)) / 100;
  const stepUp = Math.max(0, Math.min(30, input.annualStepUpPct)) / 100;

  let invested = Math.max(0, input.initialAmount);
  let bearVal = invested;
  let baseVal = invested;
  let bullVal = invested;
  let currentMonthly = input.mode === "sip" ? Math.max(0, input.monthlyContribution) : 0;

  const yearlySchedule: InvestmentYearRow[] = [];

  for (let year = 1; year <= years; year++) {
    for (let m = 0; m < 12; m++) {
      if (input.mode === "sip" && currentMonthly > 0) {
        invested += currentMonthly;
        bearVal += currentMonthly;
        baseVal += currentMonthly;
        bullVal += currentMonthly;
      }
      bearVal *= 1 + bearRate / 12;
      baseVal *= 1 + baseRate / 12;
      bullVal *= 1 + bullRate / 12;
    }

    const deflator = Math.pow(1 + inflation, year);
    yearlySchedule.push({
      year,
      invested: r0(invested),
      bearValue: r0(bearVal),
      baseValue: r0(baseVal),
      bullValue: r0(bullVal),
      realBaseValue: r0(baseVal / deflator),
    });

    if (input.mode === "sip") {
      currentMonthly *= 1 + stepUp;
    }
  }

  return {
    totalInvested: r0(invested),
    baseFinalValue: r0(baseVal),
    realBaseFinalValue: yearlySchedule[yearlySchedule.length - 1].realBaseValue,
    bearFinalValue: r0(bearVal),
    bullFinalValue: r0(bullVal),
    wealthGainBase: r0(baseVal - invested),
    xirrApproxPct: Number((baseRate * 100).toFixed(1)),
    yearlySchedule,
    disclaimer:
      "Hypothetical constant-rate compounding illustration only — actual market returns fluctuate with drawdowns, taxes, and fees.",
  };
}
