export type PayCalcMethod = "fixed_per_cutoff" | "per_day" | "per_hour" | "percent_of_basic" | "manual";
export type PayKind = "earning" | "deduction";

export type PayComponentLike = {
  name: string;
  kind: PayKind;
  calcMethod: PayCalcMethod;
  amount: string | number;
};

export type PayLine = {
  name: string;
  kind: PayKind;
  calcMethod: PayCalcMethod;
  amount: number;
  computed: number;
};

export type PayrollComputation = {
  basicPay: number;
  lines: PayLine[];
  grossPay: number;
  totalDeductions: number;
  netPay: number;
};

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function computeLine(
  component: PayComponentLike,
  context: { basicPay: number; daysWorked: number; hoursWorked: number },
): PayLine {
  const amount = Number(component.amount) || 0;
  let raw: number;
  switch (component.calcMethod) {
    case "fixed_per_cutoff":
      raw = amount;
      break;
    case "per_day":
      raw = amount * context.daysWorked;
      break;
    case "per_hour":
      raw = amount * context.hoursWorked;
      break;
    case "percent_of_basic":
      raw = (context.basicPay * amount) / 100;
      break;
    case "manual":
      raw = amount;
      break;
  }
  return {
    name: component.name,
    kind: component.kind,
    calcMethod: component.calcMethod,
    amount,
    computed: round2(raw),
  };
}

export function computePayroll(input: {
  dailyRate: number;
  daysWorked: number;
  hoursWorked: number;
  components: PayComponentLike[];
}): PayrollComputation {
  const basicPay = round2(input.dailyRate * input.daysWorked);
  const lines = input.components.map((component) =>
    computeLine(component, {
      basicPay,
      daysWorked: input.daysWorked,
      hoursWorked: input.hoursWorked,
    }),
  );
  const earnings = lines.filter((l) => l.kind === "earning").reduce((sum, l) => sum + l.computed, 0);
  const deductions = lines.filter((l) => l.kind === "deduction").reduce((sum, l) => sum + l.computed, 0);
  const grossPay = round2(basicPay + earnings);
  const totalDeductions = round2(deductions);
  return {
    basicPay,
    lines,
    grossPay,
    totalDeductions,
    netPay: round2(grossPay - totalDeductions),
  };
}
