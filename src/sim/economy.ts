import config from '../data/economy.json';
import { type GameState } from './block';
import { advanceTenants, generateApplicants, tenantLabel } from './tenants';

export interface MonthReport {
  month: number;
  rent: number;
  costs: number;
  interest: number;
  net: number;
  cash: number;
  lost: boolean;
  applicants: number;
  notices: string[];
  movedOut: string[];
}

/** Apply one month's rent, running costs and mortgage interest without mutating the input. */
export function endMonth(state: GameState): { state: GameState; report: MonthReport } {
  const rent = state.leases.reduce((sum, lease) => sum + lease.rent, 0);
  const costs = state.rooms.length * config.runningCostPerRoom;
  const interest = Math.round(state.mortgage * config.mortgageAnnualRate / 12);
  const net = rent - costs - interest;
  const cash = state.cash + net;
  const lost = cash < -config.overdraftLimit;
  const month = state.month + 1;
  const afterPayments = { ...state, month, cash, lost };
  const tenantChanges = advanceTenants(afterPayments);
  const leases = tenantChanges.leases;
  const applicants = lost ? [] : generateApplicants(state.seed, month, { ...afterPayments, leases });
  const nextState = { ...afterPayments, leases, applicants };
  return {
    state: nextState,
    report: {
      month, rent, costs, interest, net, cash, lost,
      applicants: applicants.length,
      notices: tenantChanges.notices.map((id) => tenantLabel(state.leases.find((lease) => lease.id === id)?.tenant ?? '')),
      movedOut: tenantChanges.movedOut.map((id) => tenantLabel(state.leases.find((lease) => lease.id === id)?.tenant ?? '')),
    },
  };
}

/** Repay an amount of mortgage principal from available cash. */
export function repayMortgage(state: GameState, amount: number): GameState {
  if (state.lost) return state;
  if (!Number.isFinite(amount) || amount <= 0) return state;
  const payment = Math.min(Math.floor(amount), state.cash, state.mortgage);
  if (payment <= 0) return state;
  return { ...state, cash: state.cash - payment, mortgage: state.mortgage - payment };
}

/** Additional borrowing is limited to the configured multiple of current monthly rent. */
export function availableMortgage(state: GameState): number {
  const monthlyRent = state.leases.reduce((sum, lease) => sum + lease.rent, 0);
  const capacity = Math.floor(monthlyRent * config.mortgageCapacityRentMonths);
  return Math.max(0, capacity - state.mortgage);
}

export function borrowMortgage(state: GameState, amount: number): GameState {
  if (state.lost) return state;
  if (!Number.isFinite(amount) || amount <= 0) return state;
  const borrowed = Math.min(Math.floor(amount), availableMortgage(state));
  if (borrowed <= 0) return state;
  return { ...state, cash: state.cash + borrowed, mortgage: state.mortgage + borrowed };
}

export const monthlyInterest = (mortgage: number): number =>
  Math.round(mortgage * config.mortgageAnnualRate / 12);

export const roomCost = config.newRoomCost;
export const runningCostPerRoom = config.runningCostPerRoom;
export const overdraftLimit = config.overdraftLimit;
