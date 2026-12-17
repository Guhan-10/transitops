/**
 * Status buttons and expense categories (Stages 2.4, 2.7). generated/rules.json is written
 * by `npm run rules:doc` in backend/ from status-rules.js; a backend test fails if it drifts.
 */
import RULES from './generated/rules.json';

/** Buttons a person may press for a vehicle/driver in `status`: [{ label, send }]. */
export function statusActions(kind, status) {
  return RULES[kind].actions.filter(a => a.from === status);
}

export const VEHICLE_STATUSES = RULES.vehicle.statuses;
export const DRIVER_STATUSES  = RULES.driver.statuses;
export const EXPENSE_TYPES    = RULES.expenseTypes;
